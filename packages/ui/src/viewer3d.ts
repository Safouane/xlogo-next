// SPDX-License-Identifier: Apache-2.0
import './style.css';
import type { Settings, ViewerScene } from '@xlogo-next/host-api';
import { createTranslator, type LanguageCode, loadLanguage, loadUiStrings, type Translator } from '@xlogo-next/locales';
import { Color, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyLanguage, applyTexts } from './i18n';
import { placeIcons } from './icons';
import { FogDialog, LightDialog } from './viewer-dialogs';
import { ViewerLighting } from './viewer-lights';
import { type BuiltScene, buildScene, disposeScene } from './viewer-scene';

/**
 * The 3D viewer (section 5.4): the scene `polyview` recorded, turned with
 * the left mouse button, moved with the right one and zoomed with the wheel,
 * with four light buttons and a fog button. It opens in its own window, on
 * demand, so Three.js loads only then (12.2). One window: `polyview` again
 * shows the new scene in it (decision D5). Its words follow the active
 * language and its colours the theme.
 */

const EMPTY: ViewerScene = { shapes: [], labels: [] };
/** Where the camera starts when nothing was recorded: the drawing's own camera (decision D1). */
const START_DISTANCE = 1000;

async function translatorFor(code: LanguageCode): Promise<Translator> {
  const [language, strings] = await Promise.all([loadLanguage(code), loadUiStrings(code)]);
  return createTranslator(code, strings, language.names);
}

function buildPage(): { stage: HTMLElement; message: HTMLElement; empty: HTMLElement; toolbar: HTMLElement } {
  const lights = [1, 2, 3, 4]
    .map((number) => `<button class="tool labelled" type="button" data-light="${number}"><span data-icon="light"></span><span>${number}</span></button>`)
    .join('');
  document.body.className = 'viewer';
  document.body.innerHTML = `
    <div class="toolbar viewer-toolbar" role="toolbar">
      ${lights}
      <button class="tool" type="button" data-action="fog" data-title="viewer.fog"><span data-icon="fog"></span></button>
      <span class="separator" role="separator"></span>
      <button class="tool" type="button" data-action="reset" data-title="viewer.resetView"><span data-icon="resetView"></span></button>
      <span class="spacer"></span>
      <span class="viewer-help" data-text="viewer.help"></span>
    </div>
    <div class="viewer-stage" dir="ltr"><p class="viewer-empty" hidden></p></div>
    <div class="viewer-message" role="alert" hidden></div>`;
  placeIcons(document.body);
  return {
    stage: document.querySelector('.viewer-stage')!,
    message: document.querySelector('.viewer-message')!,
    empty: document.querySelector('.viewer-empty')!,
    toolbar: document.querySelector('.viewer-toolbar')!,
  };
}

async function start(): Promise<void> {
  const host = window.xlogoHost;
  const startedAt = performance.now();
  const [options, startup] = await Promise.all([host.viewerOptions(), host.startup()]);
  let settings: Settings = startup.settings;
  let language: LanguageCode = startup.language;
  let t = await translatorFor(language);
  const { stage, message, empty, toolbar } = buildPage();

  const showWords = (): void => {
    document.documentElement.dataset.theme = settings.theme;
    applyLanguage(t);
    applyTexts(document, t);
    document.title = `${t('viewer.title')} – XLogo-Next`;
    for (const button of toolbar.querySelectorAll<HTMLElement>('[data-light]')) {
      const text = t('viewer.light', { number: Number(button.dataset.light) });
      button.title = text;
      button.setAttribute('aria-label', text);
    }
    empty.textContent = t('viewer.empty');
  };
  showWords();

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    message.hidden = false;
    message.textContent = t('viewer.noWebgl', { detail });
    host.viewerReport({ ok: false, error: detail });
    return;
  }
  renderer.setPixelRatio(window.devicePixelRatio);
  stage.prepend(renderer.domElement);

  const scene = new Scene();
  const background = (): Color => new Color(getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#10141a');
  scene.background = background();
  const camera = new PerspectiveCamera(45, 1, 1, 200_000);
  const controls = new OrbitControls(camera, renderer.domElement);
  const lighting = new ViewerLighting(scene);
  const draw = (): void => renderer.render(scene, camera);
  controls.addEventListener('change', draw);

  const resize = (): void => {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  };
  new ResizeObserver(resize).observe(stage);

  let built: BuiltScene | undefined;
  /** Puts the whole scene in view, looking along z as the drawing's camera does. */
  const fit = (): void => {
    const centre = built?.bounds?.center;
    const radius = built?.bounds?.radius ?? 0;
    const distance = radius > 0 ? (radius * 1.25) / Math.sin((camera.fov * Math.PI) / 360) : START_DISTANCE;
    controls.target.set(centre?.x ?? 0, centre?.y ?? 0, centre?.z ?? 0);
    camera.position.set(controls.target.x, controls.target.y, controls.target.z + distance);
    camera.near = Math.max(0.5, distance / 1000);
    camera.far = distance * 50 + radius * 10;
    camera.updateProjectionMatrix();
    controls.update();
    draw();
  };
  const show = (recorded: ViewerScene): void => {
    if (built) {
      scene.remove(built.root);
      disposeScene(built.root);
    }
    built = buildScene(recorded);
    scene.add(built.root);
    empty.hidden = built.bounds !== undefined;
    // For the end-to-end tests: what the viewer shows.
    document.body.dataset.triangles = String(built.triangles);
    fit();
  };
  show(options.scene ?? EMPTY);
  host.onViewerScene((recorded) => show(recorded));

  // The light and fog dialogs (5.4), made when first opened.
  const lightDialogs = new Map<number, LightDialog>();
  let fogDialog: FogDialog | undefined;
  const changed = (): void => {
    lighting.apply();
    document.body.dataset.lights = String(lighting.lightCount());
    draw();
  };
  document.body.dataset.lights = String(lighting.lightCount());
  toolbar.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('button');
    if (!button) return;
    if (button.dataset.light) {
      const number = Number(button.dataset.light);
      let dialog = lightDialogs.get(number);
      if (!dialog) {
        dialog = new LightDialog(t, number, lighting.lights[number - 1]!, changed);
        lightDialogs.set(number, dialog);
      }
      dialog.open();
    } else if (button.dataset.action === 'fog') {
      fogDialog ??= new FogDialog(t, lighting.fog, changed);
      fogDialog.open();
    } else if (button.dataset.action === 'reset') {
      fit();
    }
  });

  host.onSettingsChanged((changedSettings) => {
    settings = changedSettings;
    const refresh = (): void => {
      showWords();
      for (const dialog of lightDialogs.values()) dialog.setTranslator(t);
      fogDialog?.setTranslator(t);
      scene.background = background();
      lighting.apply();
      draw();
    };
    if (changedSettings.language === language) {
      refresh();
      return;
    }
    language = changedSettings.language;
    void translatorFor(language).then((loaded) => {
      t = loaded;
      refresh();
    });
  });

  // The layout check (7.1): the main process steps through the viewer and its dialogs.
  if (startup.layoutCheck) {
    const { measureLayout } = await import('./layout-check');
    const page = window as unknown as Record<string, unknown>;
    page.xlogoLayoutStep = async (name: string) => {
      for (const dialog of document.querySelectorAll('dialog')) if (dialog.open) dialog.close();
      const choose = (kind: string): void => {
        const select = document.querySelector<HTMLSelectElement>('dialog[open] select')!;
        select.value = kind;
        select.dispatchEvent(new Event('input', { bubbles: true }));
      };
      if (name === 'viewer:light') {
        toolbar.querySelector<HTMLElement>('[data-light="1"]')!.click();
        choose('spot');
      } else if (name === 'viewer:fog') {
        toolbar.querySelector<HTMLElement>('[data-action="fog"]')!.click();
        choose('linear');
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      return measureLayout(name);
    };
    page.xlogoLayoutSteps = ['viewer', 'viewer:light', 'viewer:fog'];
  }

  resize();
  const loadMs = performance.now() - startedAt;
  if (options.benchmarkSeconds === undefined) return;

  // The benchmark (12.4): the scene turns for a while and the frame rate is reported.
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const measureFrom = performance.now();
  let frames = 0;
  renderer.setAnimationLoop(() => {
    if (built) built.root.rotation.y += 0.01;
    draw();
    frames++;
    const seconds = (performance.now() - measureFrom) / 1000;
    if (seconds < options.benchmarkSeconds!) return;
    renderer.setAnimationLoop(null);
    host.viewerReport({
      ok: true,
      webglRenderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown',
      webglVendor: info ? String(gl.getParameter(info.UNMASKED_VENDOR_WEBGL)) : 'unknown',
      triangles: built?.triangles ?? 0,
      loadMs,
      frames,
      seconds,
      fps: frames / seconds,
    });
  });
}

start().catch((error: unknown) => {
  window.xlogoHost.viewerReport({ ok: false, error: error instanceof Error ? error.message : String(error) });
});

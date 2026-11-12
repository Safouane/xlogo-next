// SPDX-License-Identifier: Apache-2.0
import './style.css';
import type { Settings } from '@xlogo-next/host-api';
import { commandNamesOf, createTranslator, type LanguageCode, loadLanguage, loadUiStrings, type Translator } from '@xlogo-next/locales';
import { runBenchmark } from './benchmark';
import { CommandLine } from './command-line';
import { ProgramDialogs } from './dialogs';
import type { EditorPanel } from './editor-panel';
import { EngineClient } from './engine-client';
import type { RunResult } from './engine-protocol';
import { errorText } from './error-text';
import { HistoryView } from './history';
import { applyLanguage, applyTexts } from './i18n';
import { placeIcons } from './icons';
import { keyCode, mouseEventCode } from './input-state';
import { describeMenu } from './menu';
import type { PreferencesDialog } from './preferences';
import { Splitter } from './splitter';
import { Stage } from './stage';

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
};

/** Each toolbar zoom step, and each Ctrl+wheel notch. */
const ZOOM_STEP = 1.25;

/** The default interface font for labels (section 4.3). */
function defaultFontFamily(): string {
  const platform = navigator.userAgent;
  if (platform.includes('Windows')) return 'Segoe UI';
  if (platform.includes('Mac')) return 'Helvetica Neue';
  return 'sans-serif';
}

/**
 * The system's font families in alphabetical order, numbered from 0 by
 * `setfontname` (section 6.4, decision D4). Uses Chromium's Local Font
 * Access, which the main process allows for this app only.
 */
async function systemFontFamilies(): Promise<string[]> {
  const query = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
  if (!query) return [];
  try {
    const fonts = await query();
    return [...new Set(fonts.map((font) => font.family))].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  } catch {
    return [];
  }
}

function applyTheme(settings: Settings): void {
  document.documentElement.dataset.theme = settings.theme;
}

/** Loads a language's interface text and command names together. */
async function loadTranslator(code: LanguageCode): Promise<{ t: Translator; commandNames: ReadonlySet<string> }> {
  const [language, strings] = await Promise.all([loadLanguage(code), loadUiStrings(code)]);
  // The words that open and close a procedure are coloured as commands too.
  const commandNames = new Set([...commandNamesOf(language.names), language.words.to.toLowerCase(), language.words.end.toLowerCase()]);
  return { t: createTranslator(code, strings, language.names), commandNames };
}

async function start(): Promise<void> {
  // Outside Electron, as in the browser preview used while developing, a stand-in host is used.
  const host = (window as Partial<Window>).xlogoHost ?? (await import('./preview-host')).createPreviewHost();
  const startup = await host.startup();
  let settings = startup.settings;
  applyTheme(settings);

  const history = new HistoryView($('history'));
  const status = $('status');
  const engine = new EngineClient();
  engine.fontFamilies = systemFontFamilies;
  engine.onPrint = (lines) => history.append(lines);
  engine.onClearText = () => history.clear();

  // Only the active language is loaded: its command table and its interface text.
  let languageCode: LanguageCode = startup.language;
  let [{ t, commandNames }] = await Promise.all([
    loadTranslator(languageCode),
    engine.start({ pixelRatio: window.devicePixelRatio, defaultFont: defaultFontFamily(), language: languageCode, separation: settings.separation }),
  ]);
  const dialogs = new ProgramDialogs(() => t);
  engine.dialogs = (request) => dialogs.show(request);
  const commandLine = new CommandLine($<HTMLInputElement>('command'), $('command-line'));
  let procedures: string[] = [];
  /** The main command (7.2, 9.1), run by Play. */
  let mainCommand = '';
  const play = $<HTMLButtonElement>('play');
  const showPlay = (): void => {
    play.disabled = mainCommand === '';
    play.title = mainCommand === '' ? t('toolbar.play.none') : t('toolbar.play.command', { command: mainCommand });
  };
  history.onPick = (text) => commandLine.set(text);

  const showLanguage = (): void => {
    applyLanguage(t);
    applyTexts(document, t);
    host.setMenu(describeMenu(t, startup.version));
    showPlay();
    commandLine.setNames(commandNames, procedures);
  };
  placeIcons(document);
  showLanguage();

  $('app').hidden = false;
  // The splitter first, so the drawing area has its width when the stage first fits the drawing to it.
  const splitter = new Splitter($('panes'), $('stage'), $('splitter'), settings.separation);
  splitter.onCommit = (share) => {
    engine.setSeparation(share);
    void host.updateSettings({ separation: share });
  };
  // `setseparation` moves the splitter for this session; only the user's own moves are saved.
  engine.onSeparation = (share) => splitter.set(share);
  const stage = new Stage($('scroller'), $<HTMLCanvasElement>('drawing'), document.getElementById('overlay') as unknown as SVGSVGElement, {
    surface: () => engine.surface,
    display: () => engine.display,
  });

  const camera = $<HTMLButtonElement>('camera');
  stage.onAnimationChange = (on) => {
    camera.hidden = !on;
  };
  camera.addEventListener('click', () => engine.leaveAnimation());

  const showResult = (result: RunResult): void => {
    if (result.outcome === 'error') history.appendText(errorText(t, result), 'error');
    else if (result.outcome === 'stopped') history.appendText(t('status.stopped'), 'error');
    status.textContent = t('status.finished', { count: result.statements, ms: Math.round(result.engineMs) });
    procedures = result.procedures;
    commandLine.setNames(commandNames, procedures);
  };

  const run = async (source: string): Promise<void> => {
    if (engine.busy) return;
    status.textContent = t('status.running');
    const result = await engine.run(source);
    // A dialog left open by a stopped program goes with it.
    dialogs.closeAll();
    showResult(result);
  };

  // The editor and Preferences load on first use.
  let editor: EditorPanel | undefined;
  const editorState = () => ({ t, commands: commandNames, procedures: new Set(procedures.map((name) => name.toLowerCase())), highlighting: settings.syntaxHighlighting });
  const openEditor = async (names?: readonly string[]): Promise<void> => {
    if (!editor) {
      const { EditorPanel } = await import('./editor-panel');
      editor = new EditorPanel(editorState(), {
        load: (wanted) => engine.editorText(wanted),
        save: async (text, command) => {
          const reply = await engine.define(text, command);
          procedures = reply.procedures;
          commandLine.setNames(commandNames, procedures);
          if (!reply.ok) return errorText(t, reply);
          mainCommand = command.trim();
          showPlay();
          return undefined;
        },
        closed: () => engine.editorClosed(settings.clearScreenOnEditorClose, settings.clearVariablesOnEditorClose),
        editCommand: (command) => host.editCommand(command),
      });
    } else {
      editor.update(editorState());
    }
    await editor.open(names);
  };
  engine.onEdit = (names) => void openEditor(names);
  let preferences: PreferencesDialog | undefined;
  const openPreferences = async (): Promise<void> => {
    if (!preferences) {
      const { PreferencesDialog } = await import('./preferences');
      preferences = new PreferencesDialog(t, (change) => void host.updateSettings(change));
    }
    preferences.show(settings);
  };

  const actions: Readonly<Record<string, () => void>> = {
    zoomIn: () => stage.zoomBy(ZOOM_STEP),
    zoomOut: () => stage.zoomBy(1 / ZOOM_STEP),
    cut: () => host.editCommand('cut'),
    copy: () => host.editCommand('copy'),
    paste: () => host.editCommand('paste'),
    editor: () => void openEditor(),
    play: () => {
      if (mainCommand === '' || engine.busy) return;
      history.appendText(mainCommand, 'command');
      void run(mainCommand);
    },
    stop: () => engine.stop(),
    preferences: () => void openPreferences(),
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>('.toolbar [data-action]')) {
    // Clipboard buttons act on the field that had focus, so the button must not take it.
    button.addEventListener('mousedown', (event) => {
      if (['cut', 'copy', 'paste'].includes(button.dataset.action!)) event.preventDefault();
    });
    button.addEventListener('click', () => actions[button.dataset.action!]?.());
  }
  host.onMenu((id) => actions[id]?.());

  window.addEventListener('keydown', (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'e' && !editor?.isOpen) {
      event.preventDefault();
      void openEditor();
    }
  });
  // While a program runs, keys go to it (key?, readchar), except in its dialogs and with Ctrl or Alt.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!engine.busy || dialogs.isOpen || editor?.isOpen || event.ctrlKey || event.altKey || event.metaKey) return;
      const code = keyCode(event);
      if (code === undefined) return;
      engine.input.recordKey(code);
      event.preventDefault();
    },
    { capture: true },
  );
  const stageElement = $('stage');
  const recordMouse = (event: PointerEvent): void => {
    if (!engine.busy) return;
    const [x, y] = stage.drawingPoint(event.clientX, event.clientY);
    engine.input.recordMouse(mouseEventCode(event), x, y);
  };
  stageElement.addEventListener('pointermove', recordMouse);
  stageElement.addEventListener('pointerdown', recordMouse);
  stageElement.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      stage.zoomBy(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, event.clientX, event.clientY);
    },
    { passive: false },
  );

  host.onSettingsChanged((changed) => {
    settings = changed;
    applyTheme(settings);
    if (settings.separation !== splitter.value) {
      splitter.set(settings.separation);
      engine.setSeparation(settings.separation);
    }
    preferences?.refresh(settings);
    editor?.update(editorState());
    if (settings.language !== languageCode) {
      const code = settings.language;
      void loadTranslator(code).then((loaded) => {
        if (settings.language !== code || code === languageCode) return;
        languageCode = code;
        ({ t, commandNames } = loaded);
        engine.setLanguage(code);
        showLanguage();
        editor?.update(editorState());
        preferences?.setLanguage(t);
      });
    }
  });

  commandLine.onRun = (text) => {
    if (engine.busy) return;
    history.appendText(text, 'command');
    commandLine.set('');
    void run(text);
  };

  host.onBenchmarkStart((request) => {
    runBenchmark(engine, stage, request, status).then(
      (scenarios) => host.benchmarkDone(scenarios),
      (error: unknown) => host.benchmarkFailed(error instanceof Error ? (error.stack ?? error.message) : String(error)),
    );
  });

  await stage.nextFrame();
  await stage.nextFrame();
  $('splash').remove();
  commandLine.input.focus();
  host.mark('usable', { crossOriginIsolated: window.crossOriginIsolated });
}

start().catch((error: unknown) => {
  const splash = document.getElementById('splash');
  if (splash) splash.textContent = `XLogo-Next could not start: ${error instanceof Error ? error.message : String(error)}`;
  window.xlogoHost?.benchmarkFailed(error instanceof Error ? (error.stack ?? error.message) : String(error));
});

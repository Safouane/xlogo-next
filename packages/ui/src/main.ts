// SPDX-License-Identifier: Apache-2.0
import './style.css';
import type { Settings } from '@xlogo-next/host-api';
import {
  commandNamesOf,
  createTranslator,
  type LanguageCode,
  loadLanguage,
  loadManual,
  loadTranslationNotes,
  loadUiStrings,
  type Translator,
  type UiStrings,
} from '@xlogo-next/locales';
import { runBenchmark } from './benchmark';
import { applyAppearance, drawingDefaults } from './appearance';
import { CaptureSelection, captureImage, printImage } from './capture';
import { CommandLine } from './command-line';
import { confirmDialog, ProgramDialogs } from './dialogs';
import type { EditorPanel } from './editor-panel';
import type { ManualPanel } from './manual-panel';
import type { TranslatePanel } from './translate-panel';
import { EngineClient } from './engine-client';
import type { RunResult } from './engine-protocol';
import { errorText } from './error-text';
import { HistoryView } from './history';
import { historyHtml, historyRtf, historyText } from './history-export';
import { applyLanguage, applyTexts } from './i18n';
import { placeIcons } from './icons';
import { keyCode, mouseEventCode } from './input-state';
import { describeMenu } from './menu';
import type { PreferencesDialog } from './preferences';
import { ProgramFiles, type ProgramState } from './program-files';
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

/** Loads a language's interface text, with the user's corrections on top (decision M5), and its command names. */
async function loadTranslator(
  code: LanguageCode,
  corrections: Readonly<Record<string, string>> = {},
): Promise<{ t: Translator; commandNames: ReadonlySet<string>; toWord: string }> {
  const [language, shipped] = await Promise.all([loadLanguage(code), loadUiStrings(code)]);
  // The checks load only when there are corrections to check.
  const strings: UiStrings =
    Object.keys(corrections).length > 0 ? { ...shipped, ...(await import('./corrections')).usableCorrections(code, corrections) } : shipped;
  // The words that open and close a procedure are coloured as commands too.
  const commandNames = new Set([...commandNamesOf(language.names), language.words.to.toLowerCase(), language.words.end.toLowerCase()]);
  return { t: createTranslator(code, strings, language.names), commandNames, toWord: language.words.to.toLowerCase() };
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
  // Sound (6.15): the player, the synthesiser and the SoundFont load with the first note (12.2).
  // With a MIDI output chosen in Preferences, the notes go to that device instead.
  let player: import('@xlogo-next/sound').SoundPlayer | undefined;
  let playerOutput = '';
  const midiAccess = (): Promise<MIDIAccess> => navigator.requestMIDIAccess({ sysex: false });
  const midiOutputs = async (): Promise<readonly string[]> => [...(await midiAccess()).outputs.values()].map((port) => port.name ?? port.id);
  const soundPlayer = async (): Promise<import('@xlogo-next/sound').SoundPlayer> => {
    if (player && playerOutput !== settings.midiOutput) {
      player.stop();
      player = undefined;
    }
    if (!player) {
      const { SoundPlayer, PLAYER_URLS, midiEngine } = await import('@xlogo-next/sound');
      const wanted = settings.midiOutput;
      const port = wanted ? [...(await midiAccess().catch(() => undefined))?.outputs.values() ?? []].find((output) => (output.name ?? output.id) === wanted) : undefined;
      // An absent device falls back to the built-in synthesiser.
      player = port ? new SoundPlayer(PLAYER_URLS, async (_urls, volume) => midiEngine(port, volume)) : new SoundPlayer(PLAYER_URLS);
      playerOutput = wanted;
      player.setVolume(settings.soundVolume);
    }
    return player;
  };
  engine.sound = {
    play: async (notes) => {
      const playing = await soundPlayer();
      await playing.play(notes);
      // For the end-to-end tests: how many notes reached the synthesiser.
      document.body.dataset.soundNotes = String(playing.scheduled);
    },
    playMp3: async (bytes) => (await soundPlayer()).playMp3(bytes),
    stopMp3: () => player?.stopMp3(),
    defaultInstrument: () => settings.soundInstrument,
  };
  engine.onStop = () => player?.stop();
  // The network (6.19): the indicator shows while listentcp waits (7.1); STOP ends the wait.
  const networkIndicator = $('network');
  engine.net = async (request) => {
    if (request.op === 'listen') networkIndicator.hidden = false;
    try {
      return await host.net(request);
    } finally {
      if (request.op === 'listen') networkIndicator.hidden = true;
    }
  };
  const stopSoundOnly = engine.onStop;
  engine.onStop = () => {
    stopSoundOnly();
    if (!networkIndicator.hidden) void host.net({ op: 'cancel' });
  };

  // Only the active language is loaded: its command table and its interface text.
  let languageCode: LanguageCode = startup.language;
  /** The corrections the interface shows now, to notice when Help > Translate changes them. */
  let shownCorrections = JSON.stringify(settings.translationCorrections[languageCode] ?? {});
  let [{ t, commandNames, toWord }] = await Promise.all([
    loadTranslator(languageCode, settings.translationCorrections[languageCode]),
    engine.start({
      pixelRatio: window.devicePixelRatio,
      defaultFont: defaultFontFamily(),
      language: languageCode,
      separation: settings.separation,
      defaults: drawingDefaults(settings),
      speed: settings.drawingSpeed,
    }),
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
  // The look Preferences gives the history, editor and the border around the drawing (8.2).
  const showAppearance = async (): Promise<void> => {
    const image = settings.borderKind === 'image' && settings.borderImage ? await host.borderImage() : undefined;
    applyAppearance(settings, $('stage'), image);
  };
  void showAppearance();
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

  // On-screen controls (6.17). A click runs its action at once when nothing runs; during a
  // program it waits, in order, until the program ends (decision G1).
  const clicks: { id: string; index: number }[] = [];
  const runClicks = async (): Promise<void> => {
    while (clicks.length > 0 && !engine.busy) {
      const { id, index } = clicks.shift()!;
      status.textContent = t('status.running');
      const result = await engine.runControl(id, index);
      dialogs.closeAll();
      showResult(result);
    }
  };
  engine.onControls = (controls) => stage.setControls(controls);
  stage.onControl = (id, index) => {
    clicks.push({ id, index });
    void runClicks();
  };
  engine.onIdle = () => void runClicks();
  // STOP also drops clicks still waiting.
  const stopSound = engine.onStop;
  engine.onStop = () => {
    stopSound();
    clicks.length = 0;
  };

  // The editor and Preferences load on first use.
  let editor: EditorPanel | undefined;
  const editorState = () => ({ t, commands: commandNames, procedures: new Set(procedures.map((name) => name.toLowerCase())), highlighting: settings.syntaxHighlighting });
  const openEditor = async (names?: readonly string[], extra?: string): Promise<void> => {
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
    await editor.open(names, extra);
  };
  engine.onEdit = (names) => void openEditor(names);
  let preferences: PreferencesDialog | undefined;
  const openPreferences = async (): Promise<void> => {
    if (!preferences) {
      const { PreferencesDialog } = await import('./preferences');
      preferences = new PreferencesDialog(t, host, systemFontFamilies, {
        midiOutputs,
        tryInstrument: (instrument) => {
          // Doh, me, soh and doh above, as `sequence [0.25 doh me soh :+ doh]` would play them.
          const notes = [60, 64, 67, 72].map((pitch, index) => ({ start: index * 0.25, duration: index === 3 ? 0.75 : 0.25, pitch, instrument }));
          void soundPlayer().then((playing) => playing.play(notes)).catch(() => {});
        },
      });
    }
    preferences.show(settings);
  };

  /** A program was loaded, cleared or changed by a tool: new procedure names and main command. */
  const programChanged = (state: ProgramState): void => {
    procedures = [...state.procedures];
    mainCommand = state.mainCommand;
    commandLine.setNames(commandNames, procedures);
    showPlay();
  };
  const programs = new ProgramFiles({
    host,
    engine,
    t: () => t,
    status: (text) => (status.textContent = text),
    error: (text) => history.appendText(text, 'error'),
    confirm: (message, ok) => confirmDialog(t, message, ok),
    changed: programChanged,
  });
  const runMainCommand = (): void => {
    if (mainCommand === '' || engine.busy) return;
    history.appendText(mainCommand, 'command');
    void run(mainCommand);
  };

  // Capture image (8.1): the whole drawing, or the region dragged on it.
  const drawingCanvas = $<HTMLCanvasElement>('drawing');
  const selection = new CaptureSelection($('stage'), drawingCanvas, () => engine.busy);
  const captureSave = async (): Promise<void> => {
    const chosen = await host.chooseSavePath(
      t('capture.save.title'),
      [
        { name: t('file.filter.png'), extensions: ['png'] },
        { name: t('file.filter.jpeg'), extensions: ['jpg', 'jpeg'] },
      ],
      'drawing.png',
    );
    if (!chosen) return;
    const bytes = await captureImage(drawingCanvas, selection.selected, /\.jpe?g$/i.test(chosen) ? 'image/jpeg' : 'image/png');
    if (!(await host.writeFile(chosen, bytes))) history.appendText(t('file.saveError', { name: chosen }), 'error');
  };
  const captureCopy = async (): Promise<void> => {
    host.copyImage(await captureImage(drawingCanvas, selection.selected, 'image/png'));
    status.textContent = t('capture.copied');
  };

  // File, Text, Save as (8.1): RTF keeps colours and styles; HTML and plain text too.
  const saveHistory = async (): Promise<void> => {
    const chosen = await host.chooseSavePath(
      t('history.save.title'),
      [
        { name: t('file.filter.rtf'), extensions: ['rtf'] },
        { name: t('file.filter.html'), extensions: ['html', 'htm'] },
        { name: t('file.filter.text'), extensions: ['txt'] },
      ],
      `${t('area.history')}.rtf`,
    );
    if (!chosen) return;
    const lines = history.allLines();
    const text = /\.rtf$/i.test(chosen)
      ? historyRtf(lines)
      : /\.html?$/i.test(chosen)
        ? historyHtml(lines, t('area.history'), t.language, t.direction)
        : historyText(lines);
    if (!(await host.writeFile(chosen, text))) history.appendText(t('file.saveError', { name: chosen }), 'error');
  };

  // The manual (8.1): loads, in the active language only, when first opened.
  let manual: ManualPanel | undefined;
  const openManual = async (page?: string): Promise<void> => {
    if (!manual) {
      const [{ ManualPanel: Panel }, content] = await Promise.all([import('./manual-panel'), loadManual(languageCode)]);
      manual = new Panel(t, {
        // A sample goes on the command line as one line; comment lines are left out.
        tryOnCommandLine: (code) =>
          commandLine.set(
            code
              .split('\n')
              .map((line) => line.trim())
              .filter((line) => line !== '' && !line.startsWith('#'))
              .join(' '),
          ),
        tryInEditor: (code) => void openEditor(undefined, code),
        isDefinition: (code) => code.trim().toLowerCase().startsWith(`${toWord} `),
      });
      manual.setManual(t, content);
    }
    manual.open(page);
  };

  // Help > Translate (8.1, decisions M5 and M6): loads when first opened.
  let translate: TranslatePanel | undefined;
  /** The language whose strings the panel shows. */
  let translateLanguage: LanguageCode | undefined;
  const exportCorrections = async (): Promise<string | false | undefined> => {
    const chosen = await host.chooseSavePath(t('translate.export.title'), [{ name: t('file.filter.corrections'), extensions: ['json'] }], `xlogo-next-corrections-${languageCode}.json`);
    if (!chosen) return undefined;
    // The file `pnpm translate:import` reads, to merge the corrections into ui/overrides.
    const file = { format: 'xlogo-next-corrections', version: 1, language: languageCode, app: startup.version, corrections: settings.translationCorrections[languageCode] ?? {} };
    return (await host.writeFile(chosen, `${JSON.stringify(file, null, 2)}\n`)) ? chosen : false;
  };
  const showTranslateLanguage = async (): Promise<void> => {
    const code = languageCode;
    const [shipped, notes] = await Promise.all([loadUiStrings(code), loadTranslationNotes(code)]);
    if (code !== languageCode) return;
    translate?.setLanguage(t, code, shipped, notes);
    translateLanguage = code;
  };
  const openTranslate = async (): Promise<void> => {
    if (!translate) {
      const { TranslatePanel: Panel } = await import('./translate-panel');
      translate = new Panel(t, {
        corrections: () => settings.translationCorrections[languageCode] ?? {},
        save: async (corrections) => {
          settings = await host.updateSettings({ translationCorrections: { ...settings.translationCorrections, [languageCode]: corrections } });
        },
        exportCorrections,
      });
    }
    if (translateLanguage !== languageCode) await showTranslateLanguage();
    translate.open();
  };

  const tools = () => import('./tools');
  const actions: Readonly<Record<string, () => void>> = {
    new: () => void programs.newProgram(),
    open: () => void programs.open(),
    save: () => void programs.save(),
    saveAs: () => void programs.saveAs(),
    captureSave: () => void captureSave(),
    capturePrint: () => void captureImage(drawingCanvas, selection.selected, 'image/png').then(printImage),
    captureCopy: () => void captureCopy(),
    textSaveAs: () => void saveHistory(),
    penColor: () => void tools().then((module) => module.pickColor(engine, 'pen')),
    screenColor: () => void tools().then((module) => module.pickColor(engine, 'screen')),
    startupFiles: () => void tools().then((module) => module.openStartupFiles(t, host, engine, () => settings)),
    procedureEraser: () =>
      void tools().then((module) => module.openProcedureEraser(t, engine, (names) => programChanged({ procedures: names, mainCommand }))),
    codeTranslator: () => void tools().then((module) => module.openCodeTranslator(t, languageCode, () => host.editCommand('copy'))),
    zoomIn: () => stage.zoomBy(ZOOM_STEP),
    zoomOut: () => stage.zoomBy(1 / ZOOM_STEP),
    cut: () => host.editCommand('cut'),
    copy: () => host.editCommand('copy'),
    paste: () => host.editCommand('paste'),
    editor: () => void openEditor(),
    play: runMainCommand,
    stop: () => engine.stop(),
    preferences: () => void openPreferences(),
    manual: () => void openManual(),
    translate: () => void openTranslate(),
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
      if (!engine.busy || dialogs.isOpen || editor?.isOpen || manual?.isOpen || translate?.isOpen || event.ctrlKey || event.altKey || event.metaKey) return;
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
    void showAppearance();
    engine.setPreferences(drawingDefaults(settings), settings.drawingSpeed);
    player?.setVolume(settings.soundVolume);
    if (settings.separation !== splitter.value) {
      splitter.set(settings.separation);
      engine.setSeparation(settings.separation);
    }
    preferences?.refresh(settings);
    editor?.update(editorState());
    // A new language, or new corrections from Help > Translate: the interface text loads again and shows at once.
    const corrections = JSON.stringify(settings.translationCorrections[settings.language] ?? {});
    if (settings.language !== languageCode || corrections !== shownCorrections) {
      const code = settings.language;
      void loadTranslator(code, settings.translationCorrections[code]).then((loaded) => {
        // A later change has its own load.
        if (settings.language !== code || JSON.stringify(settings.translationCorrections[code] ?? {}) !== corrections) return;
        if (code === languageCode && corrections === shownCorrections) return;
        const newLanguage = code !== languageCode;
        languageCode = code;
        shownCorrections = corrections;
        ({ t, commandNames, toWord } = loaded);
        if (manual) void loadManual(code).then((loadedManual) => manual?.setManual(t, loadedManual));
        if (newLanguage) engine.setLanguage(code);
        showLanguage();
        editor?.update(editorState());
        preferences?.setLanguage(t);
        if (translate) {
          if (newLanguage) void showTranslateLanguage();
          else translate.setTranslator(t);
        }
      });
    }
  });

  commandLine.onRun = (text) => {
    if (engine.busy) return;
    history.appendText(text, 'command');
    commandLine.set('');
    void run(text);
  };

  engine.onQuit = () => host.quit();
  // `polyview` (5.4): the viewer window opens, or shows the new scene (decision D5).
  engine.onScene = (scene) => void host.open3d({ scene });
  host.onOpenFiles((files, runMain) => {
    void programs.load(files).then((loaded) => {
      if (loaded && runMain) runMainCommand();
    });
  });

  host.onBenchmarkStart((request) => {
    // Benchmarks run at full drawing speed, whatever the preferences say.
    engine.setPreferences(drawingDefaults(settings), 10);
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

  // The layout check (7.1): the main process opens each view through these and measures it.
  if (startup.layoutCheck) {
    const { LAYOUT_STEPS, layoutStep } = await import('./layout-check');
    const views = {
      openPreferences: async (tab: string) => {
        await openPreferences();
        preferences?.selectTab(tab);
      },
      openEditor: () => openEditor(),
      openManual: (page?: string) => openManual(page),
      openTranslate: () => openTranslate(),
      openLanguages: async () => {
        (await import('./first-run')).languageDialog(t, languageCode);
      },
      showControls: () =>
        stage.setControls([
          { id: 'button', kind: 'button', caption: t('sound.try'), items: [], position: [-300, 200] },
          { id: 'menu', kind: 'menu', caption: '', items: [t('theme.light'), t('theme.dark'), t('theme.highContrast')], position: [0, 200] },
        ]),
      showNetwork: () => {
        networkIndicator.hidden = false;
      },
      closeAll: () => {
        stage.setControls([]);
        networkIndicator.hidden = true;
        preferences?.close();
        editor?.close();
        manual?.close();
        translate?.close();
        for (const dialog of document.querySelectorAll('dialog')) if (dialog.open) dialog.close();
      },
    };
    const page = window as unknown as Record<string, unknown>;
    page.xlogoLayoutSteps = [...LAYOUT_STEPS];
    page.xlogoLayoutStep = (name: string) => layoutStep(name, views);
  }

  // The first run asks for the language, French chosen (7.1, decision I4).
  if (startup.firstRun) {
    const { firstRun } = await import('./first-run');
    await firstRun(t, host, languageCode, startup.oldSettings, async (code) => (await loadTranslator(code)).t);
  }

  // After the window is usable: startup files (8.1), then the command line's programs (9.2).
  if (settings.startupFiles.length > 0) {
    const files = await Promise.all(settings.startupFiles.map((file) => host.readProgram(file)));
    for (const file of files) if (!file.ok) history.appendText(t('file.openError', { location: file.location, detail: file.detail }), 'error');
    const texts = files.flatMap((file) => (file.ok ? [file.text] : []));
    if (texts.length > 0) {
      const reply = await engine.request({ op: 'loadLibrary', texts });
      if (!reply.ok) history.appendText(errorText(t, reply), 'error');
    }
  }
  if (startup.files.length > 0 && (await programs.load(startup.files)) && startup.runMain) runMainCommand();
}

start().catch((error: unknown) => {
  const splash = document.getElementById('splash');
  if (splash) splash.textContent = `XLogo-Next could not start: ${error instanceof Error ? error.message : String(error)}`;
  window.xlogoHost?.benchmarkFailed(error instanceof Error ? (error.stack ?? error.message) : String(error));
});

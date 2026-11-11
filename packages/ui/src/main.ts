// SPDX-License-Identifier: Apache-2.0
import './style.css';
import { commandNamesOf, DEFAULT_LANGUAGE, loadLanguage } from '@xlogo-next/locales';
import { createEditor } from './editor';
import { EngineClient } from './engine-client';
import type { RunResult } from './engine-protocol';
import { runBenchmark } from './benchmark';
import { Stage } from './stage';

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
};

const SAMPLE_PROGRAM = `# Un premier dessin
videecran
fixecouleurcrayon [31 122 92]
repete 36 [
  repete 4 [av 180 td 90]
  td 10
]
`;

const MAX_HISTORY_LINES = 2000;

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

async function start(): Promise<void> {
  const host = window.xlogoHost;
  const history = $('history');
  const status = $('status');
  const runButton = $<HTMLButtonElement>('run');

  const appendHistory = (text: string, className?: string): void => {
    const line = document.createElement('div');
    line.textContent = text;
    if (className) line.className = className;
    history.append(line);
    while (history.childElementCount > MAX_HISTORY_LINES) history.firstElementChild?.remove();
    history.scrollTop = history.scrollHeight;
  };

  const engine = new EngineClient();
  engine.fontFamilies = systemFontFamilies;
  engine.onPrint = (lines) => lines.forEach((line) => appendHistory(line));
  // The app always starts in French (decided 2026-11-11); only that language's table is loaded.
  const [language] = await Promise.all([
    loadLanguage(DEFAULT_LANGUAGE),
    engine.start({ pixelRatio: window.devicePixelRatio, defaultFont: defaultFontFamily() }),
  ]);

  $('app').hidden = false;
  const stage = new Stage($('scroller'), $<HTMLCanvasElement>('drawing'), document.getElementById('overlay') as unknown as SVGSVGElement, {
    surface: () => engine.surface,
    display: () => engine.display,
  });
  const camera = $<HTMLButtonElement>('camera');
  stage.onAnimationChange = (on) => {
    camera.hidden = !on;
  };
  camera.addEventListener('click', () => engine.leaveAnimation());
  const editor = createEditor($('editor'), SAMPLE_PROGRAM, commandNamesOf(language.names));

  const showResult = (result: RunResult): void => {
    if (result.outcome === 'error') appendHistory(`${result.errorKey}${result.detail ? `: ${result.detail}` : ''}`, 'error');
    else if (result.outcome === 'stopped') appendHistory('Stopped.', 'error');
    status.textContent = `${result.statements.toLocaleString('en')} instructions in ${result.engineMs.toFixed(0)} ms`;
  };

  const run = async (source: string): Promise<void> => {
    if (engine.busy) return;
    runButton.disabled = true;
    status.textContent = 'Running…';
    showResult(await engine.run(source));
    runButton.disabled = false;
  };

  runButton.addEventListener('click', () => void run(editor.state.doc.toString()));
  $('stop').addEventListener('click', () => engine.stop());
  $('open3d').addEventListener('click', () => void host.open3d());

  const commandLine = $<HTMLInputElement>('command');
  commandLine.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || engine.busy || commandLine.value.trim() === '') return;
    appendHistory(commandLine.value, 'command');
    void run(commandLine.value);
    commandLine.value = '';
  });

  host.onBenchmarkStart((request) => {
    runBenchmark(engine, stage, request, status).then(
      (scenarios) => host.benchmarkDone(scenarios),
      (error: unknown) => host.benchmarkFailed(error instanceof Error ? (error.stack ?? error.message) : String(error)),
    );
  });

  await stage.nextFrame();
  await stage.nextFrame();
  $('splash').remove();
  host.mark('usable', { crossOriginIsolated: window.crossOriginIsolated });
}

start().catch((error: unknown) => {
  const splash = document.getElementById('splash');
  if (splash) splash.textContent = `XLogo-Next could not start: ${error instanceof Error ? error.message : String(error)}`;
  window.xlogoHost?.benchmarkFailed(error instanceof Error ? (error.stack ?? error.message) : String(error));
});

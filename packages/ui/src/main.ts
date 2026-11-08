// SPDX-License-Identifier: Apache-2.0
import './style.css';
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

const SAMPLE_PROGRAM = `# A first drawing
clearscreen
setpencolor [31 122 92]
repeat 36 [
  repeat 4 [fd 180 rt 90]
  rt 10
]
`;

const MAX_HISTORY_LINES = 2000;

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
  engine.onPrint = (lines) => lines.forEach((line) => appendHistory(line));
  await engine.start(window.devicePixelRatio);

  $('app').hidden = false;
  const stage = new Stage($('stage'), $<HTMLCanvasElement>('drawing'), $('turtle'), engine.surface);
  const editor = createEditor($('editor'), SAMPLE_PROGRAM);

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

// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
import { coreCommands, type EngineHost, LogoError, Vm } from '@xlogo-next/core';
import {
  DisplayTable,
  Drawing,
  type DrawingSurface,
  type PixelRect,
  type Raster,
  SharedSurface,
  type Viewport,
} from '@xlogo-next/graphics';
import { type LanguageCode, loadLanguage } from '@xlogo-next/locales';
import { CanvasTextRenderer } from './canvas-text';
import type { WorkerRequest, WorkerResponse } from './engine-protocol';
import { INITIAL_BRIDGE_BYTES, WorkerFileHost } from './file-bridge';

const LOGICAL_SIZE = 1000;
/** Operations between STOP checks. Roughly 20 microseconds of work. */
const SLICE_OPERATIONS = 2048;
/** How long the worker may run before it lets queued messages through. */
const YIELD_AFTER_MS = 8;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse): void => scope.postMessage(message);
const startedAt = performance.now();

let host: WorkerHost | undefined;
let vm: Vm | undefined;
let printBuffer: string[] = [];
/** Text from `write` that no line break has ended yet. */
let partialLine = '';

function flushPrinted(endRun = false): void {
  if (endRun && partialLine !== '') {
    printBuffer.push(partialLine);
    partialLine = '';
  }
  if (printBuffer.length > 0) {
    post({ type: 'print', lines: printBuffer });
    printBuffer = [];
  }
}

/**
 * The drawing's pixels and display state, in buffers shared with the
 * interface. A new screen size or a larger turtle table replaces a buffer and
 * hands the new one to the interface.
 */
class SharedDrawingSurface implements DrawingSurface, Viewport {
  shared: SharedSurface;
  display: DisplayTable;
  /** The drawing, once it has presented, so the display table can be brought up to date before a zoom. */
  private drawing: Drawing | undefined;

  constructor(shared: SharedSurface, turtlesMax: number) {
    this.shared = shared;
    this.display = DisplayTable.allocate(turtlesMax);
  }

  get raster(): Raster {
    return this.shared;
  }

  resize(width: number, height: number): Raster {
    this.shared = SharedSurface.allocate(width, height, this.shared.stopBuffer);
    post({ type: 'surface', buffer: this.shared.buffer, width, height });
    return this.shared;
  }

  present(dirty: PixelRect | undefined, drawing: Drawing): void {
    this.drawing = drawing;
    this.shared.writeTurtle(drawing.activeTurtleView());
    if (!this.display.write(drawing)) {
      this.display = DisplayTable.allocate(Math.max(drawing.turtlesMax(), drawing.turtleCount()), this.display);
      this.display.write(drawing);
      post({ type: 'display', buffer: this.display.buffer });
    }
    if (dirty) this.shared.publish({ x0: dirty.x0, y0: dirty.y0, x1: dirty.x1 + 1, y1: dirty.y1 + 1 });
  }

  zoom(): number {
    return this.display.zoom();
  }

  setZoom(zoom: number): void {
    // The interface needs the current size to place the drawing for the new zoom.
    if (this.drawing) this.display.write(this.drawing);
    this.display.requestZoom(zoom);
  }

  zone(): readonly [number, number, number, number] {
    return this.display.zone();
  }
}

/** Everything the engine needs: the drawing, plus history, time, randomness and files. */
class WorkerHost extends Drawing implements EngineHost {
  constructor(
    readonly target: SharedDrawingSurface,
    pixelRatio: number,
    readonly files: WorkerFileHost,
    defaultFont: string,
  ) {
    super(target, {
      logicalWidth: LOGICAL_SIZE,
      logicalHeight: LOGICAL_SIZE,
      ratio: pixelRatio,
      text: new CanvasTextRenderer(),
      defaultFont,
      viewport: target,
      // Listing fonts takes time and memory, so it happens only when a program asks.
      loadFonts: () => {
        const families = files.fontFamilies();
        return { fonts: families, defaultFont: families.includes(defaultFont) ? defaultFont : (families[0] ?? defaultFont) };
      },
    });
  }

  print(text: string): void {
    printBuffer.push(partialLine + text);
    partialLine = '';
  }

  write(text: string): void {
    const lines = (partialLine + text).split('\n');
    partialLine = lines.pop()!;
    printBuffer.push(...lines);
  }

  sleep(milliseconds: number): void {
    this.publishIfLive();
    flushPrinted();
    this.target.shared.sleep(milliseconds);
  }

  random(): number {
    return Math.random();
  }

  now(): number {
    return Date.now();
  }

  uptime(): number {
    return performance.now() - startedAt;
  }
}

async function initialise(pixelRatio: number, defaultFont: string, code: LanguageCode): Promise<void> {
  // Only the active language's command table is loaded.
  const language = await loadLanguage(code);
  const size = Math.round(LOGICAL_SIZE * pixelRatio);
  const shared = SharedSurface.allocate(size, size);
  const target = new SharedDrawingSurface(shared, 16);
  const fileBridge = new SharedArrayBuffer(INITIAL_BRIDGE_BYTES);
  const files = new WorkerFileHost(
    fileBridge,
    (message) => {
      flushPrinted();
      post(message);
    },
    () => target.shared.stopRequested,
  );
  host = new WorkerHost(target, size / LOGICAL_SIZE, files, defaultFont);
  vm = new Vm(host, coreCommands, language);
  host.clearScreen();
  host.publishIfLive();
  post({
    type: 'ready',
    buffer: shared.buffer,
    width: size,
    height: size,
    stopBuffer: shared.stopBuffer,
    display: target.display.buffer,
    fileBridge,
  });
}

/** Lets queued messages through. A MessageChannel avoids the setTimeout clamp. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

async function runProgram(id: number, source: string): Promise<void> {
  const engine = vm!;
  const world = host!;
  const started = performance.now();
  const finish = (outcome: 'done' | 'stopped' | 'error', errorKey?: string, detail?: string): void => {
    const stoppedAt = outcome === 'stopped' ? performance.timeOrigin + performance.now() : undefined;
    world.endPolygon();
    world.setAnimation(false);
    world.publishIfLive();
    flushPrinted(true);
    post({
      type: 'finished',
      id,
      outcome,
      engineMs: performance.now() - started,
      statements: engine.statements,
      ...(stoppedAt === undefined ? {} : { stoppedAt }),
      ...(errorKey === undefined ? {} : { errorKey }),
      ...(detail === undefined ? {} : { detail }),
    });
  };

  try {
    engine.load(source);
    let lastYield = performance.now();
    for (;;) {
      const state = engine.runSlice(SLICE_OPERATIONS);
      if (world.target.shared.stopRequested) {
        engine.reset();
        return finish('stopped', 'error.stopped');
      }
      if (state === 'done') return finish('done');
      // The camera icon beside the history leaves animation mode (section 4.8).
      if (world.target.display.takeLeaveAnimation()) world.setAnimation(false);
      world.publishIfLive();
      const now = performance.now();
      if (now - lastYield >= YIELD_AFTER_MS) {
        flushPrinted();
        await yieldToEventLoop();
        lastYield = performance.now();
      }
    }
  } catch (error) {
    if (error instanceof LogoError) {
      if (error.key === 'error.stopped') return finish('stopped', error.key);
      return finish('error', error.key, error.detail);
    }
    finish('error', 'error.internal', error instanceof Error ? error.message : String(error));
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const message = event.data;
  if (message.type === 'init') void initialise(message.pixelRatio, message.defaultFont, message.language);
  else if (message.type === 'language') void loadLanguage(message.language).then((language) => vm?.setLanguage(language));
  else void runProgram(message.id, message.source);
};

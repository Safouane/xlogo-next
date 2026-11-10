// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
import { coreCommands, type EngineHost, LogoError, Vm } from '@xlogo-next/core';
import {
  Drawing,
  DrawingError,
  type DrawingSurface,
  type PixelRect,
  type Raster,
  SharedSurface,
} from '@xlogo-next/graphics';
import { languageFor } from '@xlogo-next/locales';
import type { WorkerRequest, WorkerResponse } from './engine-protocol';
import { CanvasTextRenderer } from './canvas-text';
import { INITIAL_BRIDGE_BYTES, WorkerFileHost } from './file-bridge';

const LOGICAL_SIZE = 1000;
/** Operations between STOP checks. Roughly 20 microseconds of work. */
const SLICE_OPERATIONS = 2048;
/** How long the worker may run before it lets queued messages through. */
const YIELD_AFTER_MS = 8;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse): void => scope.postMessage(message);
const startedAt = performance.now();

let surface: SharedSurface | undefined;
let drawing: WorkerHost | undefined;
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

/** The drawing's pixels live in the buffer shared with the interface. */
class SharedDrawingSurface implements DrawingSurface {
  constructor(private readonly shared: SharedSurface) {}

  get raster(): Raster {
    return this.shared;
  }

  resize(): Raster {
    // The interface learns to take a new buffer in the app pull request.
    throw new DrawingError('error.notAvailable', 'setscreensize');
  }

  present(dirty: PixelRect | undefined, drawing: Drawing): void {
    this.shared.writeTurtle(drawing.activeTurtleView());
    if (dirty) this.shared.publish({ x0: dirty.x0, y0: dirty.y0, x1: dirty.x1 + 1, y1: dirty.y1 + 1 });
  }
}

/** Everything the engine needs: the drawing, plus history, time, randomness and files. */
class WorkerHost extends Drawing implements EngineHost {
  readonly files: WorkerFileHost;

  constructor(
    private readonly shared: SharedSurface,
    pixelRatio: number,
    fileBridge: SharedArrayBuffer,
  ) {
    super(new SharedDrawingSurface(shared), {
      logicalWidth: LOGICAL_SIZE,
      logicalHeight: LOGICAL_SIZE,
      ratio: pixelRatio,
      text: new CanvasTextRenderer(),
    });
    this.files = new WorkerFileHost(
      fileBridge,
      (message) => {
        flushPrinted();
        post(message);
      },
      () => shared.stopRequested,
    );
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
    this.shared.sleep(milliseconds);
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

function initialise(pixelRatio: number): void {
  const size = Math.round(LOGICAL_SIZE * pixelRatio);
  const created = SharedSurface.allocate(size, size);
  const fileBridge = new SharedArrayBuffer(INITIAL_BRIDGE_BYTES);
  const host = new WorkerHost(created, size / LOGICAL_SIZE, fileBridge);
  surface = created;
  drawing = host;
  vm = new Vm(host, coreCommands, languageFor('en'));
  host.clearScreen();
  host.publishIfLive();
  post({ type: 'ready', buffer: created.buffer, width: size, height: size, fileBridge });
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
  const world = drawing!;
  const shared = surface!;
  const started = performance.now();
  const finish = (outcome: 'done' | 'stopped' | 'error', errorKey?: string, detail?: string): void => {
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
      ...(errorKey === undefined ? {} : { errorKey }),
      ...(detail === undefined ? {} : { detail }),
    });
  };

  try {
    engine.load(source);
    let lastYield = performance.now();
    for (;;) {
      const state = engine.runSlice(SLICE_OPERATIONS);
      if (shared.stopRequested) {
        engine.reset();
        return finish('stopped', 'error.stopped');
      }
      if (state === 'done') return finish('done');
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
  if (message.type === 'init') initialise(message.pixelRatio);
  else void runProgram(message.id, message.source);
};

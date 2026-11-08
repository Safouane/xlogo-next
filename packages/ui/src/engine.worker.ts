// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
import { CommandTable, LogoError, milestoneCommands, Vm, type EngineHost } from '@xlogo-next/core';
import { SharedSurface, TurtleWorld } from '@xlogo-next/graphics';
import { commandTableFor } from '@xlogo-next/locales';
import type { WorkerRequest, WorkerResponse } from './engine-protocol';

const LOGICAL_SIZE = 1000;
/** Operations between STOP checks. Roughly 20 microseconds of work. */
const SLICE_OPERATIONS = 2048;
/** How long the worker may run before it lets queued messages through. */
const YIELD_AFTER_MS = 8;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse): void => scope.postMessage(message);

let surface: SharedSurface | undefined;
let turtle: TurtleWorld | undefined;
let vm: Vm | undefined;
let printBuffer: string[] = [];

function flushPrinted(): void {
  if (printBuffer.length > 0) {
    post({ type: 'print', lines: printBuffer });
    printBuffer = [];
  }
}

function initialise(pixelRatio: number): void {
  const size = Math.round(LOGICAL_SIZE * pixelRatio);
  const created = SharedSurface.allocate(size, size);
  const world = new TurtleWorld(created, LOGICAL_SIZE, LOGICAL_SIZE, size / LOGICAL_SIZE);
  const host: EngineHost = {
    forward: (distance) => world.forward(distance),
    right: (degrees) => world.right(degrees),
    home: () => world.home(),
    clearScreen: () => world.clearScreen(),
    wash: () => world.wash(),
    setPenDown: (down) => world.setPenDown(down),
    setPenColor: (r, g, b) => world.setPenColor(r, g, b),
    setTurtleVisible: (visible) => world.setTurtleVisible(visible),
    setAnimation: (on) => world.setAnimation(on),
    repaint: () => world.repaint(),
    print: (text) => printBuffer.push(text),
    sleep: (milliseconds) => {
      world.publishIfLive();
      flushPrinted();
      created.sleep(milliseconds);
    },
    random: (limit) => Math.floor(Math.random() * limit),
  };
  surface = created;
  turtle = world;
  vm = new Vm(host, new CommandTable(milestoneCommands, commandTableFor('en')));
  world.clearScreen();
  world.publishIfLive();
  post({ type: 'ready', buffer: created.buffer, width: size, height: size });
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
  const world = turtle!;
  const shared = surface!;
  const started = performance.now();
  const finish = (outcome: 'done' | 'stopped' | 'error', errorKey?: string, detail?: string): void => {
    world.setAnimation(false);
    world.publishIfLive();
    flushPrinted();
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
      if (shared.stopRequested) return finish('stopped', 'error.stopped');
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
    if (error instanceof LogoError) return finish('error', error.key, error.detail);
    finish('error', 'error.internal', error instanceof Error ? error.message : String(error));
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const message = event.data;
  if (message.type === 'init') initialise(message.pixelRatio);
  else void runProgram(message.id, message.source);
};

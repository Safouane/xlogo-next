// SPDX-License-Identifier: Apache-2.0
import type { BenchmarkRequest, BenchmarkScenarios, FrameStats } from '@xlogo-next/host-api';
import type { EngineClient } from './engine-client';
import type { Stage } from './stage';

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

const ANIMATION_PROGRAM = 'animation repeat 100000 [fd 1 rt 1] repaint stopanimation';
/** Clears and redraws every pixel each cycle: the worst case for repaint. */
const FULL_REPAINT_PROGRAM = 'animation forever [wash repeat 360 [fd 3 rt 1] rt 7 repaint]';
const LIVE_DRAWING_PROGRAM = 'clearscreen forever [fd 3 rt 1]';
const TYPICAL_2D_PROGRAM = `clearscreen setpencolor [31 122 92]
repeat 120 [repeat 90 [fd 6 rt 4] rt 3]
penup home pendown setpencolor [179 38 30]
repeat 2000 [fd repcount/20 rt 91]`;

function median(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Runs a program that never ends, records frames for a while, then stops it. */
async function measureFrames(engine: EngineClient, stage: Stage, program: string, seconds: number): Promise<FrameStats> {
  const finished = engine.run(program);
  await delay(300);
  stage.startRecording();
  await delay(seconds * 1000);
  const stats = stage.stopRecording();
  engine.stop();
  await finished;
  return stats;
}

async function measureStop(engine: EngineClient, program: string, samples: number): Promise<number[]> {
  const latencies: number[] = [];
  for (let n = 0; n < samples; n++) {
    const finished = engine.run(program);
    await delay(120 + Math.random() * 120);
    const pressed = performance.now();
    engine.stop();
    const result = await finished;
    if (result.outcome !== 'stopped') throw new Error(`Program ended with ${result.outcome}, expected a stop.`);
    latencies.push(performance.now() - pressed);
  }
  return latencies;
}

export async function runBenchmark(
  engine: EngineClient,
  stage: Stage,
  request: BenchmarkRequest,
  status: HTMLElement,
): Promise<BenchmarkScenarios> {
  const host = window.xlogoHost;
  const say = (text: string): void => {
    status.textContent = `Benchmark: ${text}`;
  };
  const expectDone = async (source: string): Promise<void> => {
    const result = await engine.run(source);
    if (result.outcome !== 'done') throw new Error(`Program failed: ${result.errorKey} ${result.detail ?? ''}`);
  };

  say('idle memory');
  await delay(request.quick ? 500 : 3000);
  const memoryIdle = await host.memorySection('idle');

  say('100,000 steps');
  const animationRuns: BenchmarkScenarios['animation100k']['runs'][number][] = [];
  for (let n = 0; n < (request.quick ? 1 : 5); n++) {
    await expectDone('clearscreen hideturtle');
    await stage.nextFrame();
    const started = performance.now();
    const result = await engine.run(ANIMATION_PROGRAM);
    if (result.outcome !== 'done') throw new Error(`Animation run failed: ${result.errorKey}`);
    await stage.nextFrame();
    animationRuns.push({ engineMs: result.engineMs, totalMs: performance.now() - started, statements: result.statements });
  }

  say('STOP latency');
  const stopSamples = request.quick ? 3 : 20;
  const drawing = await measureStop(engine, 'forever [fd 1 rt 1]', stopSamples);
  const sleeping = await measureStop(engine, 'wait 6000', stopSamples);
  const stopAll = [...drawing, ...sleeping];

  const frameSeconds = request.quick ? 1 : 6;
  // Sampled here because focus matters for the frame rate, and the 3D window takes it later.
  const hasFocus = document.hasFocus();
  say('full repaint frame rate');
  await expectDone('clearscreen hideturtle');
  const framesFullRepaint = await measureFrames(engine, stage, FULL_REPAINT_PROGRAM, frameSeconds);
  say('live drawing frame rate');
  await expectDone('showturtle');
  const framesLiveDrawing = await measureFrames(engine, stage, LIVE_DRAWING_PROGRAM, frameSeconds);

  say('typical 2D memory');
  await host.memorySection('frames');
  await expectDone(TYPICAL_2D_PROGRAM);
  await delay(request.quick ? 300 : 2000);
  const memory2d = await host.memorySection('2d');

  say('3D scene');
  const viewer = (await host.open3d({ benchmarkSeconds: request.quick ? 1 : 5 })) ?? { ok: false, error: 'No report from the viewer.' };
  const memory3d = await host.memorySection('3d');
  await host.close3d();

  return {
    environment: {
      crossOriginIsolated: window.crossOriginIsolated,
      devicePixelRatio: window.devicePixelRatio,
      bufferWidth: engine.surface.width,
      bufferHeight: engine.surface.height,
      visibilityState: document.visibilityState,
      hasFocus,
      jsHeapSizeLimitMb: performance.memory ? Math.round(performance.memory.jsHeapSizeLimit / 1048576) : null,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height,
      firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
      hardwareConcurrency: navigator.hardwareConcurrency,
    },
    animation100k: {
      program: ANIMATION_PROGRAM,
      runs: animationRuns,
      worstTotalMs: Math.max(...animationRuns.map((run) => run.totalMs)),
    },
    stopLatency: { drawing, sleeping, maxMs: Math.max(...stopAll), p50Ms: median(stopAll) },
    framesFullRepaint,
    framesLiveDrawing,
    memoryIdle,
    memory2d,
    memory3d,
    viewer,
  };
}

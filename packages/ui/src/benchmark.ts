// SPDX-License-Identifier: Apache-2.0
import type { Scene } from '@xlogo-next/core';
import type { BenchmarkRequest, BenchmarkScenarios, FrameStats } from '@xlogo-next/host-api';
import type { EngineClient } from './engine-client';
import type { Stage } from './stage';

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

// The programs are in French, the app's language: the same instructions as before, by their French names.
const ANIMATION_PROGRAM = 'animation repete 100000 [av 1 td 1] rafraichis stopanimation';
/** Clears and redraws every pixel each cycle: the worst case for repaint. */
const FULL_REPAINT_PROGRAM = 'animation repetetoujours [nettoie repete 360 [av 3 td 1] td 7 rafraichis]';
const LIVE_DRAWING_PROGRAM = 'videecran repetetoujours [av 3 td 1]';
/**
 * The 3D memory budget's scene (decision D6): 720 polygons of 36 sides,
 * about 24,500 triangles, recorded in perspective mode and shown by `polyaf`
 * (polyview), as a program would.
 */
const SCENE_3D_PROGRAM = 'perspective videecran cachetortue repete 720 [polydef repete 36 [av 15 td 10] polyfin rd 0.5 cabre 1] polyaf';
/** About two seconds of music in three instruments, the first notes of a session: the SoundFont loads. */
const SOUND_PROGRAM = 'efseq seq [0.15 do re mi fa sol la si :+ do] finstr 40 findseq 0 seq [0.3 sol mi do :- sol] finstr 73 findseq 0 seq [1.2 :+ do] joue';
const TYPICAL_2D_PROGRAM = `videecran fixecouleurcrayon [31 122 92]
repete 120 [repete 90 [av 6 td 4] td 3]
levecrayon origine baissecrayon fixecouleurcrayon [179 38 30]
repete 2000 [av compteur/20 td 91]`;

function median(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Runs the 3D program and takes the scene its `polyaf` hands over, instead of opening the viewer for it. */
async function recordScene(engine: EngineClient): Promise<Scene> {
  const shown = engine.onScene;
  try {
    const recorded = new Promise<Scene>((resolve) => {
      engine.onScene = resolve;
    });
    const result = await engine.run(SCENE_3D_PROGRAM);
    if (result.outcome !== 'done') throw new Error(`3D program failed: ${result.errorKey} ${result.detail ?? ''}`);
    return await recorded;
  } finally {
    engine.onScene = shown;
  }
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

interface StopSamples {
  /** From the press to the window hearing that the program stopped. */
  readonly latencies: number[];
  /** The part of each latency before the engine noticed STOP; the rest is delivery to the window. */
  readonly noticeMs: number[];
}

async function measureStop(engine: EngineClient, program: string, samples: number): Promise<StopSamples> {
  const latencies: number[] = [];
  const noticeMs: number[] = [];
  for (let n = 0; n < samples; n++) {
    const finished = engine.run(program);
    await delay(120 + Math.random() * 120);
    const pressed = performance.now();
    const pressedAt = performance.timeOrigin + pressed;
    engine.stop();
    const result = await finished;
    if (result.outcome !== 'stopped') throw new Error(`Program ended with ${result.outcome}, expected a stop.`);
    latencies.push(performance.now() - pressed);
    noticeMs.push(result.stoppedAt === undefined ? Number.NaN : result.stoppedAt - pressedAt);
  }
  return { latencies, noticeMs };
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
    await expectDone('videecran cachetortue');
    await stage.nextFrame();
    const started = performance.now();
    const result = await engine.run(ANIMATION_PROGRAM);
    if (result.outcome !== 'done') throw new Error(`Animation run failed: ${result.errorKey}`);
    await stage.nextFrame();
    animationRuns.push({ engineMs: result.engineMs, totalMs: performance.now() - started, statements: result.statements });
  }

  say('STOP latency');
  const stopSamples = request.quick ? 3 : 20;
  const drawing = await measureStop(engine, 'repetetoujours [av 1 td 1]', stopSamples);
  const sleeping = await measureStop(engine, 'attends 6000', stopSamples);
  const stopAll = [...drawing.latencies, ...sleeping.latencies];

  const frameSeconds = request.quick ? 1 : 6;
  // Sampled here because focus matters for the frame rate, and the 3D window takes it later.
  const hasFocus = document.hasFocus();
  say('full repaint frame rate');
  await expectDone('videecran cachetortue');
  const framesFullRepaint = await measureFrames(engine, stage, FULL_REPAINT_PROGRAM, frameSeconds);
  say('live drawing frame rate');
  await expectDone('montretortue');
  const framesLiveDrawing = await measureFrames(engine, stage, LIVE_DRAWING_PROGRAM, frameSeconds);

  say('typical 2D memory');
  await host.memorySection('frames');
  await expectDone(TYPICAL_2D_PROGRAM);
  await delay(request.quick ? 300 : 2000);
  const memory2d = await host.memorySection('2d');

  say('3D scene');
  const scene = await recordScene(engine);
  const viewer = (await host.open3d({ benchmarkSeconds: request.quick ? 1 : 5, scene })) ?? { ok: false, error: 'No report from the viewer.' };
  const memory3d = await host.memorySection('3d');
  await host.close3d();
  await expectDone('fenetre videecran');

  say('sound');
  await delay(request.quick ? 300 : 2000);
  await host.memorySection('after 3d');
  await expectDone(SOUND_PROGRAM);
  await delay(request.quick ? 300 : 2000);
  const memorySound = await host.memorySection('sound');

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
    stopLatency: {
      drawing: drawing.latencies,
      sleeping: sleeping.latencies,
      drawingNoticeMs: drawing.noticeMs,
      sleepingNoticeMs: sleeping.noticeMs,
      maxMs: Math.max(...stopAll),
      p50Ms: median(stopAll),
    },
    framesFullRepaint,
    framesLiveDrawing,
    memoryIdle,
    memory2d,
    memory3d,
    viewer,
    memorySound,
  };
}

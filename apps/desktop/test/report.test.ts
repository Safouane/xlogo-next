// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { BenchmarkScenarios, FrameStats, MemorySection } from '../../../packages/host-api/src/index';
import { parseCommandLine } from '../src/cli';
import { evaluateBudgets, isReferenceHardware, type StartupTimes } from '../src/report';

const frames: FrameStats = {
  seconds: 6,
  animationFrames: 360,
  presentedFrames: 360,
  refreshHz: 60,
  presentedFps: 60,
  frameMsP50: 16.7,
  frameMsP95: 17,
  frameMsP99: 18,
  framesOver33Ms: 0,
  blitMsMean: 2,
  blitMsMax: 4,
  workerPublishes: 400,
};

const memory = (peak: number): MemorySection => ({
  label: 'x',
  workingSetMb: peak,
  privateMb: peak / 2,
  peakWorkingSetMb: peak,
  peakPrivateMb: peak / 2,
  processes: [],
});

const startup: StartupTimes = {
  mainScriptMs: 50,
  appReadyMs: 200,
  splashVisibleMs: 900,
  nativeSplash: true,
  mainWindowShownMs: 1800,
  usableMs: 1800,
  coldStartLikely: true,
  systemUptimeSeconds: 100,
};

function scenarios(overrides: Partial<BenchmarkScenarios> = {}): BenchmarkScenarios {
  return {
    environment: {} as BenchmarkScenarios['environment'],
    animation100k: { program: '', runs: [], worstTotalMs: 900 },
    stopLatency: { drawing: [], sleeping: [], maxMs: 8, p50Ms: 3 },
    framesFullRepaint: frames,
    framesLiveDrawing: frames,
    memoryIdle: memory(200),
    memory2d: memory(300),
    memory3d: memory(500),
    viewer: { ok: true },
    ...overrides,
  };
}

const line = (id: string, input: BenchmarkScenarios) => evaluateBudgets(startup, input).find((entry) => entry.id === id)!;

describe('budget evaluation', () => {
  it('passes every budget when the measurements are within them', () => {
    expect(evaluateBudgets(startup, scenarios()).every((entry) => entry.withinBudget)).toBe(true);
  });

  it('fails when the animation run is too slow', () => {
    expect(line('animation100k', scenarios({ animation100k: { program: '', runs: [], worstTotalMs: 2000 } })).withinBudget).toBe(false);
  });

  it('judges frame rate against a slower display, not a fixed 60', () => {
    const slowDisplay = { ...frames, refreshHz: 48, presentedFps: 47 };
    expect(line('framesFullRepaint', scenarios({ framesFullRepaint: slowDisplay })).withinBudget).toBe(true);
    const dropping = { ...frames, presentedFps: 40 };
    expect(line('framesFullRepaint', scenarios({ framesFullRepaint: dropping })).withinBudget).toBe(false);
  });

  it('applies the memory budgets to the working-set peak', () => {
    expect(line('memory2d', scenarios({ memory2d: memory(400) })).withinBudget).toBe(false);
    expect(line('memory3d', scenarios({ memory3d: memory(699) })).withinBudget).toBe(true);
  });

  it('allows up to 6 s to a usable window, as amended on 10 November 2026', () => {
    const coldStart = (usableMs: number) => evaluateBudgets({ ...startup, usableMs }, scenarios()).find((entry) => entry.id === 'coldStart')!;
    expect(coldStart(5999).withinBudget).toBe(true);
    expect(coldStart(6000).withinBudget).toBe(false);
  });

  it('marks a warm start', () => {
    expect(evaluateBudgets({ ...startup, coldStartLikely: false }, scenarios()).find((entry) => entry.id === 'coldStart')?.note).toMatch(/Warm/);
  });
});

describe('reference hardware', () => {
  it('recognises only the 4 GB i5-10210U', () => {
    expect(isReferenceHardware('Intel(R) Core(TM) i5-10210U CPU @ 1.60GHz', 3.7)).toBe(true);
    expect(isReferenceHardware('Intel(R) Core(TM) i5-10210U CPU @ 1.60GHz', 16)).toBe(false);
    expect(isReferenceHardware('AMD Ryzen 9', 3.7)).toBe(false);
  });
});

describe('command line', () => {
  it('reads the benchmark flags', () => {
    expect(parseCommandLine(['app', '--benchmark', '--benchmark-out=C:\\a b\\r.json'])).toEqual({
      benchmark: true,
      benchmarkQuick: false,
      benchmarkOut: 'C:\\a b\\r.json',
      diagnosticsOut: undefined,
      language: undefined,
      runMain: false,
      tcpPort: undefined,
      files: [],
    });
  });

  it('reads program files, URLs, -a and -tcp_port, and accepts -memory', () => {
    const line = parseCommandLine(['XLogo-Next.exe', '-a', '-memory', '512', '-tcp_port', '2000', 'C:\\lessons\\star.lgo', 'https://example.org/house.LGO', 'notes.txt']);
    expect(line.files).toEqual(['C:\\lessons\\star.lgo', 'https://example.org/house.LGO']);
    expect(line.runMain).toBe(true);
    expect(line.tcpPort).toBe(2000);
  });

  it('skips the app folder when Electron runs the repository', () => {
    expect(parseCommandLine(['electron.exe', '.', 'a.lgo'], 2).files).toEqual(['a.lgo']);
    expect(parseCommandLine(['electron.exe', '.', '-lang', 'fr'], 2).files).toEqual([]);
  });

  it('reads -lang for this launch, accepting old Portuguese spellings and ignoring unknown codes', () => {
    expect(parseCommandLine(['app', '-lang', 'ar']).language).toBe('ar');
    expect(parseCommandLine(['app', '-lang', 'EN']).language).toBe('en');
    expect(parseCommandLine(['app', '-lang', 'pt']).language).toBe('pt-BR');
    expect(parseCommandLine(['app', '-lang', 'eo']).language).toBeUndefined();
    expect(parseCommandLine(['app', '-lang']).language).toBeUndefined();
  });

  it('treats quick as a benchmark', () => {
    expect(parseCommandLine(['app', '--benchmark-quick']).benchmark).toBe(true);
  });

  it('is off by default', () => {
    expect(parseCommandLine(['app', 'file.lgo']).benchmark).toBe(false);
  });
});

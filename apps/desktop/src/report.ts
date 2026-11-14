// SPDX-License-Identifier: Apache-2.0
import type { BenchmarkScenarios } from '@xlogo-next/host-api';

export interface StartupTimes {
  /** Milliseconds from the operating system creating the process. */
  readonly mainScriptMs: number;
  readonly appReadyMs: number;
  readonly splashVisibleMs: number;
  /** True when the native splash was shown; otherwise the splash time is when the main window appeared. */
  readonly nativeSplash: boolean;
  readonly mainWindowShownMs: number;
  readonly usableMs: number;
  /** True when nothing of this application has run since the computer started. */
  readonly coldStartLikely: boolean;
  readonly systemUptimeSeconds: number;
  /**
   * The process priority as Node reports it: 0 is normal, positive is lower. A run
   * started at lowered priority, as by a default scheduled task, is not valid.
   */
  readonly processPriority?: number;
}

export interface BudgetLine {
  readonly id: string;
  readonly label: string;
  readonly budget: string;
  readonly measured: string;
  readonly withinBudget: boolean;
  readonly note?: string;
}

const REFERENCE_CPU = 'i5-10210U';

export function isReferenceHardware(cpuModel: string, totalMemoryGb: number): boolean {
  return cpuModel.includes(REFERENCE_CPU) && totalMemoryGb >= 3.3 && totalMemoryGb <= 4.5;
}

/** A display refreshing below 60 Hz cannot show 60 fps, so the target follows it. */
function frameLine(id: string, label: string, stats: BenchmarkScenarios['framesFullRepaint']): BudgetLine {
  const target = Math.min(60, stats.refreshHz) * 0.95;
  return {
    id,
    label,
    budget: '60 fps',
    measured: `${stats.presentedFps.toFixed(1)} fps (display ${stats.refreshHz.toFixed(1)} Hz, p99 frame ${stats.frameMsP99.toFixed(1)} ms)`,
    withinBudget: stats.presentedFps >= target,
    note: `Passes at ${target.toFixed(1)} fps or more, which allows 5% for measurement.`,
  };
}

/** Compares the measurements with the provisional budgets in specification section 12.4. */
export function evaluateBudgets(startup: StartupTimes, scenarios: BenchmarkScenarios): BudgetLine[] {
  const { animation100k, stopLatency, memory2d, memory3d, memorySound } = scenarios;
  const lines: BudgetLine[] = [
    {
      id: 'animation100k',
      label: '100,000 fd 1 rt 1 steps in animation mode',
      budget: 'under 2000 ms',
      measured: `${animation100k.worstTotalMs.toFixed(0)} ms (worst of ${animation100k.runs.length})`,
      withinBudget: animation100k.worstTotalMs < 2000,
    },
    frameLine('framesFullRepaint', 'Animation and repaint, full drawing every frame', scenarios.framesFullRepaint),
    frameLine('framesLiveDrawing', 'Live turtle drawing', scenarios.framesLiveDrawing),
    {
      id: 'stopLatency',
      label: 'STOP latency',
      budget: 'under 50 ms',
      measured: `${stopLatency.maxMs.toFixed(1)} ms worst, ${stopLatency.p50Ms.toFixed(1)} ms median`,
      withinBudget: stopLatency.maxMs < 50,
    },
    {
      id: 'splashVisible',
      label: 'Splash visible',
      budget: 'within 2000 ms (median of five or more cold starts)',
      measured: `${startup.splashVisibleMs.toFixed(0)} ms${startup.nativeSplash ? ' (native splash)' : ' (no native splash)'}`,
      withinBudget: startup.splashVisibleMs <= 2000,
    },
    {
      id: 'coldStart',
      label: 'Cold start to usable window',
      budget: 'under 6000 ms (median of five or more cold starts)',
      measured: `${startup.usableMs.toFixed(0)} ms`,
      withinBudget: startup.usableMs < 6000,
      ...(startup.coldStartLikely ? {} : { note: 'Warm start: restart the computer and run again for a true cold start.' }),
    },
    {
      id: 'memory2d',
      label: 'Memory, typical 2D program',
      budget: 'under 400 MB total',
      measured: `${memory2d.peakWorkingSetMb.toFixed(0)} MB working set peak, ${memory2d.peakPrivateMb.toFixed(0)} MB private peak`,
      withinBudget: memory2d.peakWorkingSetMb < 400,
    },
    {
      id: 'memory3d',
      label: 'Memory, 3D scene open',
      budget: 'under 700 MB total',
      measured: `${memory3d.peakWorkingSetMb.toFixed(0)} MB working set peak, ${memory3d.peakPrivateMb.toFixed(0)} MB private peak`,
      withinBudget: memory3d.peakWorkingSetMb < 700,
    },
  ];
  if (memorySound) {
    lines.push({
      id: 'memorySound',
      label: 'Memory, sound program (SoundFont loaded)',
      budget: 'none yet; reported for the record',
      measured: `${memorySound.peakWorkingSetMb.toFixed(0)} MB working set peak, ${memorySound.peakPrivateMb.toFixed(0)} MB private peak`,
      withinBudget: true,
    });
  }
  return lines;
}

export function formatSummary(options: {
  readonly reference: boolean;
  readonly quick: boolean;
  readonly cpuModel: string;
  readonly totalMemoryGb: number;
  readonly windowsLine: string;
  readonly gpuLine: string;
  readonly budgets: readonly BudgetLine[];
  readonly warnings: readonly string[];
}): string {
  const lines = [
    'XLogo-Next benchmark',
    '',
    options.reference
      ? 'This is the reference laptop. These results feed the go/no-go decision.'
      : 'NOT THE REFERENCE LAPTOP. These numbers are neither a pass nor a fail.',
    options.quick ? 'Quick run: a smoke test only. Do not use it for the decision.' : '',
    '',
    `CPU:     ${options.cpuModel}`,
    `Memory:  ${options.totalMemoryGb.toFixed(1)} GB`,
    `Windows: ${options.windowsLine}`,
    `GPU:     ${options.gpuLine}`,
    '',
  ];
  for (const line of options.budgets) {
    lines.push(`[${line.withinBudget ? ' ok ' : 'OVER'}] ${line.label}`);
    lines.push(`       budget ${line.budget}; measured ${line.measured}`);
    if (line.note) lines.push(`       ${line.note}`);
  }
  if (options.warnings.length > 0) {
    lines.push('', 'Warnings:', ...options.warnings.map((warning) => `  - ${warning}`));
  }
  return `${lines.join('\r\n')}\r\n`;
}

// SPDX-License-Identifier: Apache-2.0
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app, type BrowserWindow } from 'electron';
import type { BenchmarkScenarios, MemorySection } from '@xlogo-next/host-api';
import { collectDiagnostics, describeGpu, describeWindows, type DiagnosticsReport } from './diagnostics';
import { evaluateBudgets, formatSummary, isReferenceHardware, type StartupTimes } from './report';

const SAMPLE_INTERVAL_MS = 250;
const FULL_TIMEOUT_MS = 6 * 60 * 1000;
const QUICK_TIMEOUT_MS = 2 * 60 * 1000;

interface Sample {
  workingSetMb: number;
  privateMb: number;
  processes: MemorySection['processes'];
}

function sampleMemory(): Sample {
  const processes = app.getAppMetrics().map((metric) => ({
    type: metric.type,
    // Which service a utility process runs, such as the network service.
    ...(metric.serviceName ? { name: metric.serviceName } : {}),
    workingSetMb: metric.memory.workingSetSize / 1024,
    // privateBytes is only reported on Windows.
    privateMb: (metric.memory.privateBytes ?? 0) / 1024,
  }));
  return {
    workingSetMb: processes.reduce((total, entry) => total + entry.workingSetMb, 0),
    privateMb: processes.reduce((total, entry) => total + entry.privateMb, 0),
    processes,
  };
}

/** Measures one launch: memory sampling, then the final report. */
export class BenchmarkRun {
  private peakWorkingSetMb = 0;
  private peakPrivateMb = 0;
  private readonly sampler: NodeJS.Timeout;
  private readonly watchdog: NodeJS.Timeout;
  private finished = false;

  constructor(
    private readonly quick: boolean,
    private readonly outPath: string,
    private readonly window: BrowserWindow,
  ) {
    this.sampler = setInterval(() => this.takeSample(), SAMPLE_INTERVAL_MS);
    this.watchdog = setTimeout(() => void this.fail('The benchmark timed out.'), quick ? QUICK_TIMEOUT_MS : FULL_TIMEOUT_MS);
  }

  private takeSample(): Sample {
    const sample = sampleMemory();
    this.peakWorkingSetMb = Math.max(this.peakWorkingSetMb, sample.workingSetMb);
    this.peakPrivateMb = Math.max(this.peakPrivateMb, sample.privateMb);
    return sample;
  }

  /** Reports memory now and the peak since the previous section, then resets the peak. */
  section(label: string): MemorySection {
    const sample = this.takeSample();
    const result: MemorySection = {
      label,
      workingSetMb: sample.workingSetMb,
      privateMb: sample.privateMb,
      peakWorkingSetMb: this.peakWorkingSetMb,
      peakPrivateMb: this.peakPrivateMb,
      processes: sample.processes,
    };
    this.peakWorkingSetMb = 0;
    this.peakPrivateMb = 0;
    return result;
  }

  async complete(startup: StartupTimes, scenarios: BenchmarkScenarios): Promise<void> {
    if (this.finished) return;
    this.stopTimers();
    const diagnostics = await collectDiagnostics();
    const budgets = evaluateBudgets(startup, scenarios);
    const reference = isReferenceHardware(diagnostics.cpu.model, diagnostics.memory.totalGb);
    const warnings = this.warnings(startup, scenarios, reference);
    const report = {
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      quick: this.quick,
      referenceHardware: reference,
      scope: reference
        ? 'Measured on the reference laptop.'
        : 'Not the reference laptop. These numbers are neither a pass nor a fail.',
      warnings,
      budgets,
      startup,
      scenarios,
      diagnostics,
      freeMemoryGbAtEnd: os.freemem() / 1073741824,
    };
    await this.write(report, formatSummary(this.summaryOptions(diagnostics, budgets, warnings, reference)));
    app.exit(0);
  }

  async fail(message: string): Promise<void> {
    if (this.finished) return;
    this.stopTimers();
    await this.write(
      { schemaVersion: 1, createdAt: new Date().toISOString(), quick: this.quick, failed: true, error: message },
      `XLogo-Next benchmark FAILED\r\n\r\n${message}\r\n`,
    );
    app.exit(1);
  }

  private stopTimers(): void {
    this.finished = true;
    clearInterval(this.sampler);
    clearTimeout(this.watchdog);
  }

  private warnings(startup: StartupTimes, scenarios: BenchmarkScenarios, reference: boolean): string[] {
    const list: string[] = [];
    const { environment, viewer } = scenarios;
    if (!reference) list.push('Not the reference laptop.');
    // The budgets are judged at the reference laptop's native 100 % scaling (decided 2026-11-12).
    if (environment.devicePixelRatio !== 1) {
      list.push(`Windows scaling is ${Math.round(environment.devicePixelRatio * 100)} %. The budgets are judged at 100 %; this run shows the higher scaling's cost.`);
    }
    if (this.quick) list.push('Quick run: too short to use for the decision.');
    if (!startup.coldStartLikely) list.push('Warm start. Restart the computer before running for a true cold-start figure.');
    if ((startup.processPriority ?? 0) > 0) {
      list.push('XLogo-Next ran at lowered priority, so startup, STOP and memory figures are not valid. Start it normally, or from a task set to normal priority.');
    }
    if (environment.visibilityState !== 'visible') {
      list.push(`The window was ${environment.visibilityState}, so frame rates are not valid. Run in the logged-in desktop session.`);
    }
    if (!environment.hasFocus) list.push('The window did not have focus when frames were measured.');
    if (!environment.crossOriginIsolated) list.push('The page was not cross-origin isolated.');
    if (!viewer.ok) list.push(`The 3D scene failed: ${viewer.error ?? 'unknown error'}.`);
    else if (/swiftshader|llvmpipe|basic render|software/i.test(viewer.webglRenderer ?? '')) {
      list.push(`3D ran on a software renderer (${viewer.webglRenderer}), not the GPU.`);
    }
    return list;
  }

  private summaryOptions(
    diagnostics: DiagnosticsReport,
    budgets: ReturnType<typeof evaluateBudgets>,
    warnings: string[],
    reference: boolean,
  ): Parameters<typeof formatSummary>[0] {
    return {
      reference,
      quick: this.quick,
      cpuModel: diagnostics.cpu.model,
      totalMemoryGb: diagnostics.memory.totalGb,
      windowsLine: describeWindows(diagnostics),
      gpuLine: describeGpu(diagnostics),
      budgets,
      warnings,
    };
  }

  private async write(report: unknown, summary: string): Promise<void> {
    await mkdir(path.dirname(this.outPath), { recursive: true });
    await writeFile(this.outPath, JSON.stringify(report, null, 2), 'utf8');
    await writeFile(this.outPath.replace(/\.json$/i, '') + '.txt', summary, 'utf8');
    if (!this.window.isDestroyed()) this.window.setTitle('XLogo-Next benchmark finished');
  }
}

export function defaultReportPath(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(app.getPath('documents'), 'XLogo-Next-Benchmark', `benchmark-${stamp}.json`);
}

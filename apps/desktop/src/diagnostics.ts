// SPDX-License-Identifier: Apache-2.0
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, screen } from 'electron';

const run = promisify(execFile);
const MB = 1048576;
const GB = 1073741824;

export interface WindowsVersion {
  readonly name: string;
  readonly displayVersion: string;
  readonly build: number;
  readonly revision: number;
  readonly edition: string;
}

export interface GpuDevice {
  readonly vendorId: string;
  readonly deviceId: string;
  readonly driverVendor: string;
  readonly driverVersion: string;
  readonly active: boolean;
}

export interface DiagnosticsReport {
  readonly generatedAt: string;
  readonly application: { name: string; version: string; electron: string; chrome: string; node: string; packaged: boolean };
  readonly system: { platform: string; release: string; arch: string };
  readonly windows: WindowsVersion | null;
  readonly cpu: { model: string; logicalProcessors: number };
  readonly memory: { totalGb: number; freeGb: number };
  readonly gpu: {
    readonly devices: readonly GpuDevice[];
    readonly renderer: string;
    readonly featureStatus: Record<string, string>;
    readonly infoError?: string;
  };
  readonly displays: readonly { width: number; height: number; scaleFactor: number; primary: boolean }[];
}

async function readWindowsVersion(): Promise<WindowsVersion | null> {
  if (process.platform !== 'win32') return null;
  const key = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
  const { stdout } = await run('reg.exe', ['query', key], { windowsHide: true });
  const values = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+REG_\S+\s+(.*)$/.exec(line);
    if (match) values.set(match[1]!, match[2]!.trim());
  }
  const build = Number(values.get('CurrentBuildNumber') ?? 0);
  const revision = Number.parseInt(values.get('UBR') ?? '0', 16);
  // Windows 11 still reports "Windows 10" in ProductName, so the build decides.
  const product = values.get('ProductName') ?? 'Windows';
  const name = build >= 22000 ? product.replace('Windows 10', 'Windows 11') : product;
  return {
    name,
    displayVersion: values.get('DisplayVersion') ?? values.get('ReleaseId') ?? 'unknown',
    build,
    revision: Number.isNaN(revision) ? 0 : revision,
    edition: values.get('EditionID') ?? 'unknown',
  };
}

interface ChromiumGpuInfo {
  gpuDevice?: { vendorId?: number; deviceId?: number; driverVendor?: string; driverVersion?: string; active?: boolean }[];
  auxAttributes?: { glRenderer?: string };
}

async function readGpu(): Promise<DiagnosticsReport['gpu']> {
  const featureStatus = { ...app.getGPUFeatureStatus() } as unknown as Record<string, string>;
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('GPU information timed out')), 8000));
    const info = (await Promise.race([app.getGPUInfo('complete'), timeout])) as ChromiumGpuInfo;
    const hex = (value: number | undefined): string => `0x${(value ?? 0).toString(16).padStart(4, '0')}`;
    return {
      devices: (info.gpuDevice ?? []).map((device) => ({
        vendorId: hex(device.vendorId),
        deviceId: hex(device.deviceId),
        driverVendor: device.driverVendor ?? 'unknown',
        driverVersion: device.driverVersion ?? 'unknown',
        active: device.active ?? false,
      })),
      renderer: info.auxAttributes?.glRenderer ?? 'unknown',
      featureStatus,
    };
  } catch (error) {
    return { devices: [], renderer: 'unknown', featureStatus, infoError: error instanceof Error ? error.message : String(error) };
  }
}

export async function collectDiagnostics(): Promise<DiagnosticsReport> {
  const [windows, gpu] = await Promise.all([readWindowsVersion().catch(() => null), readGpu()]);
  const cpus = os.cpus();
  return {
    generatedAt: new Date().toISOString(),
    application: {
      name: 'XLogo-Next',
      version: app.getVersion(),
      electron: process.versions.electron ?? 'unknown',
      chrome: process.versions.chrome ?? 'unknown',
      node: process.versions.node,
      packaged: app.isPackaged,
    },
    system: { platform: process.platform, release: os.release(), arch: process.arch },
    windows,
    cpu: { model: cpus[0]?.model.trim() ?? 'unknown', logicalProcessors: cpus.length },
    memory: { totalGb: os.totalmem() / GB, freeGb: os.freemem() / GB },
    gpu,
    displays: screen.getAllDisplays().map((display) => ({
      width: display.size.width,
      height: display.size.height,
      scaleFactor: display.scaleFactor,
      primary: display.id === screen.getPrimaryDisplay().id,
    })),
  };
}

export function describeWindows(report: DiagnosticsReport): string {
  const { windows, system } = report;
  if (!windows) return `${system.platform} ${system.release}`;
  return `${windows.name} ${windows.displayVersion}, build ${windows.build}.${windows.revision}`;
}

export function describeGpu(report: DiagnosticsReport): string {
  const device = report.gpu.devices.find((candidate) => candidate.active) ?? report.gpu.devices[0];
  const driver = device ? `driver ${device.driverVersion}` : 'driver unknown';
  return `${report.gpu.renderer}, ${driver}`;
}

export function formatDiagnostics(report: DiagnosticsReport): string {
  const lines = [
    'XLogo-Next diagnostics',
    `Generated:   ${report.generatedAt}`,
    '',
    `Application: ${report.application.name} ${report.application.version}`,
    `Electron:    ${report.application.electron} (Chromium ${report.application.chrome}, Node ${report.application.node})`,
    '',
    `Windows:     ${describeWindows(report)}`,
    `Edition:     ${report.windows?.edition ?? 'not Windows'}`,
    `Kernel:      ${report.system.release} ${report.system.arch}`,
    '',
    `CPU:         ${report.cpu.model} (${report.cpu.logicalProcessors} logical processors)`,
    `Memory:      ${report.memory.totalGb.toFixed(1)} GB total, ${report.memory.freeGb.toFixed(1)} GB free`,
    '',
    `GPU:         ${report.gpu.renderer}`,
  ];
  for (const device of report.gpu.devices) {
    lines.push(
      `  Device:    ${device.vendorId}:${device.deviceId} ${device.active ? '(active)' : ''}`.trimEnd(),
      `  Driver:    ${device.driverVendor} ${device.driverVersion}`,
    );
  }
  if (report.gpu.infoError) lines.push(`  Note:      ${report.gpu.infoError}`);
  lines.push('  Features:');
  for (const [feature, status] of Object.entries(report.gpu.featureStatus)) lines.push(`    ${feature}: ${status}`);
  lines.push('', 'Displays:');
  for (const display of report.displays) {
    lines.push(`  ${display.width} x ${display.height} at ${Math.round(display.scaleFactor * 100)}%${display.primary ? ' (primary)' : ''}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Writes the report under the user-data folder and returns its path. */
export async function saveDiagnostics(report: DiagnosticsReport): Promise<string> {
  const folder = path.join(app.getPath('userData'), 'diagnostics');
  await mkdir(folder, { recursive: true });
  const stamp = report.generatedAt.replace(/[:.]/g, '-');
  const file = path.join(folder, `diagnostics-${stamp}.txt`);
  await writeFile(file, formatDiagnostics(report), 'utf8');
  return file;
}

export const bytesToMb = (bytes: number): number => bytes / MB;

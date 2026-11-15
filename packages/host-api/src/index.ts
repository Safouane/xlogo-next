// SPDX-License-Identifier: Apache-2.0
import type { ChatLine, NetReply, NetRequest } from './net';

import type { FileReply, FileRequest } from './files';
import type { FileFilter, ImportReport, MenuDescription, ProgramFile, Settings, StartupState } from './settings';

/**
 * The narrow interface between the sandboxed interface and the host. Files,
 * directories, TCP, processes and dialogs join this as their features arrive.
 */

export interface MemorySection {
  readonly label: string;
  /** Sum across every process of the application, in megabytes. */
  readonly workingSetMb: number;
  readonly privateMb: number;
  readonly peakWorkingSetMb: number;
  readonly peakPrivateMb: number;
  readonly processes: readonly { type: string; name?: string; workingSetMb: number; privateMb: number }[];
}

export interface ViewerOptions {
  /** When set, the viewer renders continuously for this long and reports back. */
  readonly benchmarkSeconds?: number;
  /** What `polyview` recorded (5.3): the viewer shows it. */
  readonly scene?: ViewerScene;
}

/** The recorded 3D scene (5.3): shapes with x, y, z, r, g, b per vertex, and labels. */
export interface ViewerScene {
  readonly shapes: readonly { readonly kind: 'polygon' | 'line' | 'points'; readonly vertices: readonly number[] }[];
  readonly labels: readonly {
    readonly text: string;
    readonly position: readonly [number, number, number];
    readonly color: readonly [number, number, number];
    readonly size: number;
  }[];
}

export interface ViewerReport {
  readonly ok: boolean;
  readonly error?: string;
  readonly webglRenderer?: string;
  readonly webglVendor?: string;
  readonly triangles?: number;
  readonly loadMs?: number;
  readonly frames?: number;
  readonly seconds?: number;
  readonly fps?: number;
}

export interface BenchmarkRequest {
  readonly quick: boolean;
}

export interface FrameStats {
  readonly seconds: number;
  readonly animationFrames: number;
  readonly presentedFrames: number;
  readonly refreshHz: number;
  readonly presentedFps: number;
  readonly frameMsP50: number;
  readonly frameMsP95: number;
  readonly frameMsP99: number;
  readonly framesOver33Ms: number;
  readonly blitMsMean: number;
  readonly blitMsMax: number;
  readonly workerPublishes: number;
}

export interface BenchmarkScenarios {
  readonly environment: {
    readonly crossOriginIsolated: boolean;
    readonly devicePixelRatio: number;
    readonly bufferWidth: number;
    readonly bufferHeight: number;
    readonly visibilityState: string;
    readonly hasFocus: boolean;
    readonly jsHeapSizeLimitMb: number | null;
    readonly screenWidth: number;
    readonly screenHeight: number;
    readonly firstContentfulPaintMs: number | null;
    readonly hardwareConcurrency: number;
  };
  readonly animation100k: {
    readonly program: string;
    readonly runs: readonly { engineMs: number; totalMs: number; statements: number }[];
    readonly worstTotalMs: number;
  };
  readonly stopLatency: {
    readonly drawing: readonly number[];
    readonly sleeping: readonly number[];
    /** For each sample, the time until the engine noticed STOP; the rest of the latency is delivery to the window. */
    readonly drawingNoticeMs?: readonly number[];
    readonly sleepingNoticeMs?: readonly number[];
    readonly maxMs: number;
    readonly p50Ms: number;
  };
  readonly framesFullRepaint: FrameStats;
  readonly framesLiveDrawing: FrameStats;
  readonly memoryIdle: MemorySection;
  readonly memory2d: MemorySection;
  readonly memory3d: MemorySection;
  readonly viewer: ViewerReport;
  /** A short tune with three instruments (6.15): memory once the synthesiser and SoundFont are loaded. No budget yet. */
  readonly memorySound?: MemorySection;
}

export interface HostApi {
  /** Records a startup milestone in the main process. */
  mark(name: 'usable', detail?: Record<string, unknown>): void;
  open3d(options?: ViewerOptions): Promise<ViewerReport | undefined>;
  close3d(): Promise<void>;
  viewerOptions(): Promise<ViewerOptions>;
  viewerReport(report: ViewerReport): void;
  /** In the viewer window: a new `polyview` scene for the open viewer (decision D5). */
  onViewerScene(handler: (scene: ViewerScene) => void): void;
  onBenchmarkStart(handler: (request: BenchmarkRequest) => void): void;
  /** Closes the current measuring section and returns its memory use. */
  memorySection(label: string): Promise<MemorySection>;
  benchmarkDone(scenarios: BenchmarkScenarios): void;
  benchmarkFailed(message: string): void;
  /** Performs one file operation for the engine's file commands. */
  files(request: FileRequest): Promise<FileReply>;
  /** One network operation for the engine's network commands (6.19). */
  net(request: NetRequest): Promise<NetReply>;
  /** In the chat window: the conversation so far, and each new line. */
  chatLines(): Promise<readonly ChatLine[]>;
  onChatLine(handler: (line: ChatLine) => void): void;
  /** The saved settings and this launch's language. */
  startup(): Promise<StartupState>;
  /** Saves some settings; every window then hears of the change. */
  updateSettings(change: Partial<Settings>): Promise<Settings>;
  onSettingsChanged(handler: (settings: Settings) => void): void;
  /** Replaces the native menu, after a language change. */
  setMenu(menu: MenuDescription): void;
  /** Cut, copy or paste in the focused field, as the native Edit menu does. */
  editCommand(command: 'cut' | 'copy' | 'paste'): void;
  /** File, Open (8.1): lets the user choose a `.lgo` file and reads it. */
  openProgram(title: string, filters: readonly FileFilter[]): Promise<ProgramFile | undefined>;
  /** Reads a program file or fetches a URL: command-line and startup files. */
  readProgram(location: string): Promise<ProgramFile>;
  /** Lets the user choose `.lgo` files, for the startup files. */
  choosePrograms(title: string, filters: readonly FileFilter[]): Promise<string[]>;
  /** A save dialog; the chosen path may then be written with `writeFile`. */
  chooseSavePath(title: string, filters: readonly FileFilter[], defaultName: string): Promise<string | undefined>;
  /** Writes text as UTF-8, or bytes, to a path the user chose in this session. */
  writeFile(path: string, data: string | Uint8Array): Promise<boolean>;
  /** Capture image, Copy (8.1): puts a PNG on the clipboard. */
  copyImage(png: Uint8Array): void;
  /** `bye`: quits without the confirmation. */
  quit(): void;
  /** Imports old XLogo's settings file into the settings (9.4). */
  importOldSettings(): Promise<ImportReport>;
  /** Lets the user choose a picture to surround the drawing; it becomes the border image setting. Resolves with it as a data URL. */
  chooseBorderImage(title: string, filters: readonly FileFilter[]): Promise<string | undefined>;
  /** The border image of the settings, as a data URL. */
  borderImage(): Promise<string | undefined>;
  /** Files given to a second launch, such as a double-clicked `.lgo` file. */
  onOpenFiles(handler: (files: readonly string[], runMain: boolean) => void): void;
  /** A menu entry the interface handles was chosen. */
  onMenu(handler: (id: string) => void): void;
}

export * from './files';
export * from './settings';
export * from './net';

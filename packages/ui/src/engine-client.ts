// SPDX-License-Identifier: Apache-2.0
import { DisplayTable, SharedSurface } from '@xlogo-next/graphics';
import type { LanguageCode } from '@xlogo-next/locales';
import type { RunResult, WorkerRequest, WorkerResponse } from './engine-protocol';
import { FileBridgeServer } from './file-bridge';

export interface EngineStartOptions {
  readonly pixelRatio: number;
  readonly defaultFont: string;
  readonly language: LanguageCode;
}

/** The interface's handle on the engine worker. */
export class EngineClient {
  private readonly worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 1;
  private pending: { id: number; resolve: (result: RunResult) => void } | undefined;
  surface!: SharedSurface;
  display!: DisplayTable;
  private fileBridge: FileBridgeServer | undefined;
  onPrint: (lines: readonly string[]) => void = () => {};
  /** Lists the system's font families when a program first needs them. */
  fontFamilies: () => Promise<readonly string[]> = () => Promise.resolve([]);
  /** Called when `setscreensize` gives the drawing a new pixel buffer. */
  onSurface: (surface: SharedSurface) => void = () => {};

  /** Starts the worker, which allocates the shared buffers. */
  start(options: EngineStartOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message));
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const message = event.data;
        switch (message.type) {
          case 'ready': {
            this.surface = new SharedSurface(message.buffer, message.width, message.height, message.stopBuffer);
            this.display = new DisplayTable(message.display);
            // Outside Electron, as in a plain browser preview, there is no file access.
            const host = (window as Partial<Window>).xlogoHost;
            this.fileBridge = new FileBridgeServer(
              message.fileBridge,
              host ? (request) => host.files(request) : undefined,
              this.fontFamilies,
            );
            resolve();
            break;
          }
          case 'surface':
            this.surface = new SharedSurface(message.buffer, message.width, message.height, this.surface.stopBuffer);
            this.onSurface(this.surface);
            break;
          case 'display': {
            const previous = this.display;
            this.display = new DisplayTable(message.buffer);
            // Keep any request made on the old table.
            if (previous.takeLeaveAnimation()) this.display.requestLeaveAnimation();
            break;
          }
          case 'file':
          case 'file-buffer':
            void this.fileBridge?.handle(message);
            break;
          case 'print':
            this.onPrint(message.lines);
            break;
          case 'finished':
            if (this.pending?.id === message.id) {
              const { resolve: settle } = this.pending;
              this.pending = undefined;
              settle(message);
            }
            break;
        }
      };
      this.send({ type: 'init', pixelRatio: options.pixelRatio, defaultFont: options.defaultFont, language: options.language });
    });
  }

  get busy(): boolean {
    return this.pending !== undefined;
  }

  run(source: string): Promise<RunResult> {
    if (this.pending) throw new Error('The engine is already running a program.');
    this.surface.clearStop();
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      this.send({ type: 'run', id, source });
    });
  }

  stop(): void {
    this.surface.requestStop();
  }

  setLanguage(language: LanguageCode): void {
    this.send({ type: 'language', language });
  }

  /** The camera icon: leave animation mode (section 4.8). */
  leaveAnimation(): void {
    this.display.requestLeaveAnimation();
  }

  private send(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }
}

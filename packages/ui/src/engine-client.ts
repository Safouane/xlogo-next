// SPDX-License-Identifier: Apache-2.0
import { SharedSurface } from '@xlogo-next/graphics';
import type { RunResult, WorkerRequest, WorkerResponse } from './engine-protocol';
import { FileBridgeServer } from './file-bridge';

/** The interface's handle on the engine worker. */
export class EngineClient {
  private readonly worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 1;
  private pending: { id: number; resolve: (result: RunResult) => void } | undefined;
  surface!: SharedSurface;
  private fileBridge: FileBridgeServer | undefined;
  onPrint: (lines: readonly string[]) => void = () => {};

  /** Starts the worker, which allocates the shared pixel buffer. */
  start(pixelRatio: number): Promise<void> {
    return new Promise((resolve, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message));
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const message = event.data;
        if (message.type === 'ready') {
          this.surface = new SharedSurface(message.buffer, message.width, message.height);
          // Outside Electron, as in a plain browser preview, there is no file access.
          const host = (window as Partial<Window>).xlogoHost;
          this.fileBridge = new FileBridgeServer(message.fileBridge, host ? (request) => host.files(request) : undefined);
          resolve();
        } else if (message.type === 'file' || message.type === 'file-buffer') {
          void this.fileBridge?.handle(message);
        } else if (message.type === 'print') {
          this.onPrint(message.lines);
        } else if (this.pending?.id === message.id) {
          const { resolve: settle } = this.pending;
          this.pending = undefined;
          settle(message);
        }
      };
      this.send({ type: 'init', pixelRatio });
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

  private send(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }
}

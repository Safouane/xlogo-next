// SPDX-License-Identifier: Apache-2.0
import { DisplayTable, type DrawingDefaults, SharedSurface } from '@xlogo-next/graphics';
import type { LanguageCode } from '@xlogo-next/locales';
import type { ControlView, Scene } from '@xlogo-next/core';
import type { NetReply, NetRequest } from '@xlogo-next/host-api';
import type { EngineRequest, RunResult, WorkerRequest, WorkerResponse } from './engine-protocol';
import { type BridgeRequest, FileBridgeServer, type SoundBridge } from './file-bridge';
import type { HistoryLine } from './history-text';
import { InputState } from './input-state';

export interface EngineStartOptions {
  readonly pixelRatio: number;
  readonly defaultFont: string;
  readonly language: LanguageCode;
  readonly separation: number;
  readonly defaults: DrawingDefaults;
  readonly speed: number;
}

export type DialogRequest = Extract<BridgeRequest, { op: 'showMessage' | 'askText' }>;

/** The interface's handle on the engine worker. */
export class EngineClient {
  private readonly worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 1;
  private pending: { id: number; resolve: (result: RunResult) => void } | undefined;
  surface!: SharedSurface;
  display!: DisplayTable;
  /** Keyboard and mouse events for the running program (6.16). */
  readonly input = InputState.allocate();
  private fileBridge: FileBridgeServer | undefined;
  onPrint: (lines: readonly HistoryLine[]) => void = () => {};
  onClearText: () => void = () => {};
  /** `setseparation` from a program. */
  onSeparation: (share: number) => void = () => {};
  /** The on-screen controls to show (6.17). */
  onControls: (controls: readonly ControlView[]) => void = () => {};
  /** A program finished and the engine is free, as for queued control clicks (decision G1). */
  onIdle: () => void = () => {};
  /** `polyview` asks to show the recorded 3D scene. */
  onScene: (scene: Scene) => void = () => {};
  /** `edit` or `editall` from a program: open the editor on these procedures, or all. */
  onEdit: (names: readonly string[] | undefined) => void = () => {};
  /** `bye`. */
  onQuit: () => void = () => {};
  private readonly replies = new Map<number, (reply: WorkerResponse) => void>();
  /** Shows the dialog of `message` or `read`; `read` resolves with the text typed. */
  dialogs: (request: DialogRequest) => Promise<string | undefined> = () => Promise.resolve(undefined);
  /** Lists the system's font families when a program first needs them. */
  fontFamilies: () => Promise<readonly string[]> = () => Promise.resolve([]);
  /** Called when `setscreensize` gives the drawing a new pixel buffer. */
  onSurface: (surface: SharedSurface) => void = () => {};
  /** Plays the sound commands' notes and MP3s (6.15); set before `start`. */
  sound: SoundBridge | undefined;
  /** The network commands' requests (6.19); set before `start`. */
  net: ((request: NetRequest) => Promise<NetReply>) | undefined;
  /** STOP was pressed: the interface silences the sound at once. */
  onStop: () => void = () => {};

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
              (request) => this.dialogs(request),
              this.sound,
              this.net,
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
          case 'cleartext':
            this.onClearText();
            break;
          case 'separation':
            this.onSeparation(message.share);
            break;
          case 'scene':
            this.onScene(message.scene);
            break;
          case 'controls':
            this.onControls(message.controls);
            break;
          case 'edit':
            this.onEdit(message.names);
            break;
          case 'quit':
            this.onQuit();
            break;
          case 'editorText':
          case 'defined':
          case 'reply':
            this.replies.get(message.id)?.(message);
            this.replies.delete(message.id);
            break;
          case 'finished':
            if (this.pending?.id === message.id) {
              const { resolve: settle } = this.pending;
              this.pending = undefined;
              settle(message);
              // After whoever awaited the run has seen its result.
              setTimeout(() => {
                if (!this.pending) this.onIdle();
              }, 0);
            }
            break;
        }
      };
      this.send({
        type: 'init',
        pixelRatio: options.pixelRatio,
        defaultFont: options.defaultFont,
        language: options.language,
        input: this.input.buffer,
        separation: options.separation,
        defaults: options.defaults,
        speed: options.speed,
      });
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

  /** Runs the action of a clicked control: a button's, or the chosen item's of a menu. */
  runControl(control: string, index: number): Promise<RunResult> {
    if (this.pending) throw new Error('The engine is already running a program.');
    this.surface.clearStop();
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      this.send({ type: 'run', id, source: '', control: { id: control, index } });
    });
  }

  stop(): void {
    this.surface.requestStop();
    this.onStop();
  }

  setLanguage(language: LanguageCode): void {
    this.send({ type: 'language', language });
  }

  /** The editor's text and main command, for these procedures or all of them. */
  editorText(names?: readonly string[]): Promise<{ text: string; mainCommand: string }> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.replies.set(id, (reply) => {
        if (reply.type === 'editorText') resolve({ text: reply.text, mainCommand: reply.mainCommand });
      });
      this.send({ type: 'editorText', id, ...(names ? { names } : {}) });
    });
  }

  /** Defines the editor's procedures, all or none, and sets the main command. */
  define(text: string, mainCommand: string): Promise<Extract<WorkerResponse, { type: 'defined' }>> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.replies.set(id, (reply) => {
        if (reply.type === 'defined') resolve(reply);
      });
      this.send({ type: 'define', id, text, mainCommand });
    });
  }

  /** Asks the engine for work between runs. A Logo error gives `ok: false` with its key. */
  request(request: EngineRequest): Promise<Extract<WorkerResponse, { type: 'reply' }>> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.replies.set(id, (reply) => {
        if (reply.type === 'reply') resolve(reply);
      });
      this.send({ type: 'request', id, request });
    });
  }

  editorClosed(clearScreen: boolean, clearVariables: boolean): void {
    this.send({ type: 'editorClosed', clearScreen, clearVariables });
  }

  /** New drawing defaults and speed from Preferences (8.2). */
  setPreferences(defaults: DrawingDefaults, speed: number): void {
    this.send({ type: 'preferences', defaults, speed });
  }

  /** The user moved the splitter; `separation` then reports the new share. */
  setSeparation(share: number): void {
    this.send({ type: 'separation', share });
  }

  /** The camera icon: leave animation mode (section 4.8). */
  leaveAnimation(): void {
    this.display.requestLeaveAnimation();
  }

  private send(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }
}

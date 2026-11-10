// SPDX-License-Identifier: Apache-2.0
import { type DirectoryEntry, type FileHost, LogoError, type PathKind } from '@xlogo-next/core';
import { type FileReply, type FileRequest, type HomeReply, pathRules, type PathRules } from '@xlogo-next/host-api';

/**
 * Synchronous file access for the engine worker. Logo programs expect file
 * commands to complete before the next instruction, so the worker posts a
 * request to the interface and blocks with `Atomics.wait` until the reply is
 * in shared memory, as STOP does. A reply too large for the buffer makes the
 * worker send a larger one, into which the interface then writes it.
 */

const State = { Idle: 0, Pending: 1, Ready: 2, TooLarge: 3 } as const;
const HEADER_BYTES = 8;
export const INITIAL_BRIDGE_BYTES = 1 << 20;
const WAIT_SLICE_MS = 50;

export type BridgeMessage =
  | { readonly type: 'file'; readonly request: FileRequest }
  | { readonly type: 'file-buffer'; readonly buffer: SharedArrayBuffer };

/** The worker side: a `FileHost` for the engine. */
export class WorkerFileHost implements FileHost {
  private buffer: SharedArrayBuffer;
  private home: HomeReply | undefined;
  private rules: PathRules | undefined;

  constructor(
    buffer: SharedArrayBuffer,
    private readonly post: (message: BridgeMessage) => void,
    private readonly stopRequested: () => boolean,
  ) {
    this.buffer = buffer;
  }

  homeDirectory(): string {
    return this.homeReply().home;
  }

  isAbsolute(path: string): boolean {
    return this.pathRules().isAbsolute(path);
  }

  resolve(directory: string, relative: string): string {
    return this.pathRules().resolve(directory, relative);
  }

  stat(path: string): PathKind {
    return this.request({ op: 'stat', path }) as PathKind;
  }

  readText(path: string): string {
    return this.request({ op: 'read', path }) as string;
  }

  writeText(path: string, text: string): void {
    this.request({ op: 'write', path, text });
  }

  appendText(path: string, text: string): void {
    this.request({ op: 'append', path, text });
  }

  list(directory: string): readonly DirectoryEntry[] {
    return this.request({ op: 'list', path: directory }) as DirectoryEntry[];
  }

  private homeReply(): HomeReply {
    return (this.home ??= this.request({ op: 'home' }) as HomeReply);
  }

  private pathRules(): PathRules {
    return (this.rules ??= pathRules(this.homeReply().platform));
  }

  private request(request: FileRequest): unknown {
    let control = new Int32Array(this.buffer, 0, 2);
    Atomics.store(control, 0, State.Pending);
    this.post({ type: 'file', request });
    this.await(control);
    if (Atomics.load(control, 0) === State.TooLarge) {
      const needed = Atomics.load(control, 1);
      this.buffer = new SharedArrayBuffer(HEADER_BYTES + needed);
      control = new Int32Array(this.buffer, 0, 2);
      Atomics.store(control, 0, State.Pending);
      this.post({ type: 'file-buffer', buffer: this.buffer });
      this.await(control);
    }
    const length = Atomics.load(control, 1);
    const bytes = new Uint8Array(this.buffer, HEADER_BYTES, length).slice();
    Atomics.store(control, 0, State.Idle);
    const reply = JSON.parse(new TextDecoder().decode(bytes)) as FileReply;
    if (!reply.ok) throw new LogoError(reply.key, reply.detail);
    return reply.value;
  }

  private await(control: Int32Array): void {
    while (Atomics.load(control, 0) === State.Pending) {
      Atomics.wait(control, 0, State.Pending, WAIT_SLICE_MS);
      if (this.stopRequested()) {
        Atomics.store(control, 0, State.Idle);
        throw new LogoError('error.stopped');
      }
    }
  }
}

/** The interface side: answers the worker's requests through the host. */
export class FileBridgeServer {
  private pending: Uint8Array | undefined;

  constructor(
    private buffer: SharedArrayBuffer,
    private readonly perform: ((request: FileRequest) => Promise<FileReply>) | undefined,
  ) {}

  async handle(message: BridgeMessage): Promise<void> {
    if (message.type === 'file-buffer') {
      this.buffer = message.buffer;
      if (this.pending) this.write(this.pending);
      return;
    }
    let reply: FileReply;
    try {
      reply = this.perform
        ? await this.perform(message.request)
        : { ok: false, key: 'error.fileAccess', detail: 'No file access in this window' };
    } catch (error) {
      reply = { ok: false, key: 'error.fileAccess', detail: error instanceof Error ? error.message : String(error) };
    }
    this.write(new TextEncoder().encode(JSON.stringify(reply)));
  }

  private write(bytes: Uint8Array): void {
    const control = new Int32Array(this.buffer, 0, 2);
    if (bytes.length > this.buffer.byteLength - HEADER_BYTES) {
      this.pending = bytes;
      Atomics.store(control, 1, bytes.length);
      Atomics.store(control, 0, State.TooLarge);
    } else {
      this.pending = undefined;
      new Uint8Array(this.buffer, HEADER_BYTES, bytes.length).set(bytes);
      Atomics.store(control, 1, bytes.length);
      Atomics.store(control, 0, State.Ready);
    }
    Atomics.notify(control, 0);
  }
}

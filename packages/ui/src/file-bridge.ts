// SPDX-License-Identifier: Apache-2.0
import { type DirectoryEntry, type FileHost, LogoError, type Note, type PathKind, type RgbaImage } from '@xlogo-next/core';
import { type FileReply, type FileRequest, type HomeReply, type NetReply, type NetRequest, pathRules, type PathRules } from '@xlogo-next/host-api';

/**
 * Synchronous file access for the engine worker. Logo programs expect file
 * commands to complete before the next instruction, so the worker posts a
 * request to the interface and blocks with `Atomics.wait` until the reply is
 * in shared memory, as STOP does. A reply too large for the buffer makes the
 * worker send a larger one, into which the interface then writes it.
 *
 * A reply is a 4-byte length, a JSON part, and an optional binary part that
 * carries file bytes or image pixels without turning them into text.
 * Images are decoded and encoded by the interface, which has the codecs.
 */

const State = { Idle: 0, Pending: 1, Ready: 2, TooLarge: 3 } as const;
const HEADER_BYTES = 8;
export const INITIAL_BRIDGE_BYTES = 1 << 20;
const WAIT_SLICE_MS = 50;

export type ImageFormat = 'png' | 'jpeg';

/** File requests for the main process, plus the image requests the interface handles itself. */
export type BridgeRequest =
  | FileRequest
  | { readonly op: 'readImage'; readonly path: string }
  /** The system's font families, sorted, for `setfontname`. */
  | { readonly op: 'fonts' }
  /** `message` and `read` (6.6, 6.16): dialogs the interface shows; `read` replies with the text typed. */
  | { readonly op: 'showMessage'; readonly text: string }
  | { readonly op: 'askText'; readonly title: string }
  /** Sound (6.15): `play` waits for the reply, which comes when the music ends (decision S2). */
  | { readonly op: 'playNotes'; readonly notes: readonly Note[] }
  | { readonly op: 'playMp3'; readonly source: string }
  | { readonly op: 'stopMp3' }
  | { readonly op: 'defaultInstrument' }
  /** The network commands (6.19): the main process speaks TCP. */
  | { readonly op: 'net'; readonly request: NetRequest }
  | {
      readonly op: 'writeImage';
      readonly path: string;
      readonly format: ImageFormat;
      readonly width: number;
      readonly height: number;
      readonly data: Uint8Array | Uint8ClampedArray;
    };

export type BridgeMessage =
  | { readonly type: 'file'; readonly request: BridgeRequest }
  | { readonly type: 'file-buffer'; readonly buffer: SharedArrayBuffer };

/** The JSON part of a reply. `binary` says what the binary part holds. */
type ReplyHeader =
  | { readonly ok: true; readonly value: unknown; readonly binary?: 'bytes' | 'image' }
  | { readonly ok: false; readonly key: 'error.fileNotFound' | 'error.fileAccess' | 'error.network' | 'error.networkPort' | 'error.stopped'; readonly detail: string };

function encodeReply(header: ReplyHeader, binary?: Uint8Array | Uint8ClampedArray): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const bytes = new Uint8Array(4 + json.length + (binary?.length ?? 0));
  new DataView(bytes.buffer).setUint32(0, json.length);
  bytes.set(json, 4);
  if (binary) bytes.set(binary, 4 + json.length);
  return bytes;
}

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

  fontFamilies(): readonly string[] {
    return this.request({ op: 'fonts' }) as string[];
  }

  /** Shows a dialog and waits until the user closes it, or STOP. */
  message(text: string): void {
    this.request({ op: 'showMessage', text });
  }

  read(title: string): string {
    return String(this.request({ op: 'askText', title }));
  }

  readImage(path: string): RgbaImage {
    return this.request({ op: 'readImage', path }) as RgbaImage;
  }

  writeImage(path: string, image: RgbaImage, format: ImageFormat): void {
    this.request({ op: 'writeImage', path, format, width: image.width, height: image.height, data: image.data });
  }

  /** Plays the notes and waits until they end, or STOP. */
  playNotes(notes: readonly Note[]): void {
    this.request({ op: 'playNotes', notes });
  }

  /** Starts an MP3 from an absolute path or a URL. */
  playMp3(source: string): void {
    this.request({ op: 'playMp3', source });
  }

  stopMp3(): void {
    this.request({ op: 'stopMp3' });
  }

  defaultInstrument(): number {
    return Number(this.request({ op: 'defaultInstrument' }));
  }

  /** One network operation; waits for its reply, or STOP. */
  net(request: NetRequest): unknown {
    return this.request({ op: 'net', request });
  }

  private homeReply(): HomeReply {
    return (this.home ??= this.request({ op: 'home' }) as HomeReply);
  }

  private pathRules(): PathRules {
    return (this.rules ??= pathRules(this.homeReply().platform));
  }

  private request(request: BridgeRequest): unknown {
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
    const jsonLength = new DataView(bytes.buffer).getUint32(0);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + jsonLength))) as ReplyHeader;
    if (!header.ok) throw new LogoError(header.key, header.detail);
    const binary = bytes.subarray(4 + jsonLength);
    if (header.binary === 'bytes') return binary;
    if (header.binary === 'image') {
      const { width, height } = header.value as { width: number; height: number };
      return { width, height, data: new Uint8ClampedArray(binary.buffer, binary.byteOffset, binary.length) } satisfies RgbaImage;
    }
    return header.value;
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

const failure = (detail: string): ReplyHeader => ({ ok: false, key: 'error.fileAccess', detail });

/** The interface's sound, for the sound requests (6.15). */
export interface SoundBridge {
  play(notes: readonly Note[]): Promise<void>;
  playMp3(bytes: Uint8Array): Promise<void>;
  stopMp3(): void;
  defaultInstrument(): number;
}

/** The interface side: answers the worker's requests through the host, and handles images. */
export class FileBridgeServer {
  private pending: Uint8Array | undefined;

  constructor(
    private buffer: SharedArrayBuffer,
    private readonly perform: ((request: FileRequest) => Promise<FileReply>) | undefined,
    private readonly fonts: () => Promise<readonly string[]> = () => Promise.resolve([]),
    /** Shows the dialogs of `message` and `read`. */
    private readonly dialogs?: (request: Extract<BridgeRequest, { op: 'showMessage' | 'askText' }>) => Promise<string | undefined>,
    private readonly sound?: SoundBridge,
    /** The network commands' requests, to the main process. */
    private readonly net?: (request: NetRequest) => Promise<NetReply>,
  ) {}

  async handle(message: BridgeMessage): Promise<void> {
    if (message.type === 'file-buffer') {
      this.buffer = message.buffer;
      if (this.pending) this.write(this.pending);
      return;
    }
    let reply: Uint8Array;
    try {
      reply = await this.answer(message.request);
    } catch (error) {
      reply = encodeReply(failure(error instanceof Error ? error.message : String(error)));
    }
    this.write(reply);
  }

  private async answer(request: BridgeRequest): Promise<Uint8Array> {
    if (request.op === 'fonts') return encodeReply({ ok: true, value: await this.fonts() });
    if (request.op === 'showMessage' || request.op === 'askText') {
      const value = this.dialogs ? await this.dialogs(request) : undefined;
      return encodeReply({ ok: true, value: value ?? '' });
    }
    if (request.op === 'net') {
      if (!this.net) return encodeReply({ ok: false, key: 'error.network', detail: 'No network in this window' });
      return encodeReply(await this.net(request.request));
    }
    if (request.op === 'playNotes' || request.op === 'stopMp3' || request.op === 'defaultInstrument') {
      if (!this.sound) return encodeReply(failure('No sound in this window'));
      if (request.op === 'playNotes') await this.sound.play(request.notes);
      else if (request.op === 'stopMp3') this.sound.stopMp3();
      return encodeReply({ ok: true, value: request.op === 'defaultInstrument' ? this.sound.defaultInstrument() : null });
    }
    const perform = this.perform;
    if (!perform) return encodeReply(failure('No file access in this window'));
    if (request.op === 'playMp3') {
      if (!this.sound) return encodeReply(failure('No sound in this window'));
      const isUrl = /^https?:\/\//i.test(request.source);
      const reply = await perform(isUrl ? { op: 'fetchBytes', url: request.source } : { op: 'readBytes', path: request.source });
      if (!reply.ok) return encodeReply(reply);
      try {
        await this.sound.playMp3(reply.value as Uint8Array);
      } catch {
        return encodeReply(failure(`Not a playable MP3: ${request.source}`));
      }
      return encodeReply({ ok: true, value: null });
    }
    if (request.op === 'readImage') {
      const reply = await perform({ op: 'readBytes', path: request.path });
      if (!reply.ok) return encodeReply(reply);
      const image = await decodeImage(reply.value as Uint8Array, request.path);
      return encodeReply({ ok: true, value: { width: image.width, height: image.height }, binary: 'image' }, image.data);
    }
    if (request.op === 'writeImage') {
      const bytes = await encodeImage(request);
      return encodeReply(await perform({ op: 'writeBytes', path: request.path, bytes }));
    }
    const reply = await perform(request);
    if (reply.ok && reply.value instanceof Uint8Array) return encodeReply({ ok: true, value: null, binary: 'bytes' }, reply.value);
    return encodeReply(reply);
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

/** Decodes PNG or JPEG bytes with the browser's codecs. */
async function decodeImage(bytes: Uint8Array, path: string): Promise<RgbaImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  } catch {
    throw new Error(`Not a PNG or JPEG image: ${path}`);
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data };
}

async function encodeImage(request: Extract<BridgeRequest, { op: 'writeImage' }>): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(request.width, request.height);
  const context = canvas.getContext('2d')!;
  const pixels = new Uint8ClampedArray(request.width * request.height * 4);
  pixels.set(request.data);
  context.putImageData(new ImageData(pixels, request.width, request.height), 0, 0);
  const blob = await canvas.convertToBlob({ type: request.format === 'png' ? 'image/png' : 'image/jpeg', quality: 0.92 });
  return new Uint8Array(await blob.arrayBuffer());
}

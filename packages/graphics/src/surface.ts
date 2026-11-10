// SPDX-License-Identifier: Apache-2.0

/**
 * Memory shared between the engine worker and the interface: a small block of
 * control words followed by the RGBA pixels. Only the worker writes pixels.
 *
 * The STOP word lives in a separate small buffer that every surface of one
 * engine shares, so that STOP keeps working when `setscreensize` replaces
 * the pixel buffer.
 */
const enum Word {
  Lock,
  /** Unused: STOP moved to its own buffer. Kept so the layout stays stable. */
  Stop,
  HasDirty,
  DirtyX0,
  DirtyY0,
  DirtyX1,
  DirtyY1,
  Publishes,
  TurtleX,
  TurtleY,
  TurtleHeading,
  TurtleVisible,
  Count,
}

const CONTROL_BYTES = Word.Count * Int32Array.BYTES_PER_ELEMENT;
/** Turtle coordinates cross as fixed-point so that each is one atomic write. */
const FIXED_POINT = 1024;

export interface DirtyRect {
  /** Inclusive. */
  readonly x0: number;
  readonly y0: number;
  /** Exclusive. */
  readonly x1: number;
  readonly y1: number;
}

export interface TurtlePose {
  readonly x: number;
  readonly y: number;
  readonly heading: number;
  readonly visible: boolean;
}

export class SharedSurface {
  readonly pixels: Uint32Array<SharedArrayBuffer>;
  readonly bytes: Uint8ClampedArray<SharedArrayBuffer>;
  private readonly control: Int32Array<SharedArrayBuffer>;
  private readonly stopWord: Int32Array<SharedArrayBuffer>;

  constructor(
    readonly buffer: SharedArrayBuffer,
    readonly width: number,
    readonly height: number,
    /** The STOP word's buffer, shared by every surface of one engine. */
    readonly stopBuffer: SharedArrayBuffer,
  ) {
    this.control = new Int32Array(buffer, 0, Word.Count);
    this.pixels = new Uint32Array(buffer, CONTROL_BYTES, width * height);
    this.bytes = new Uint8ClampedArray(buffer, CONTROL_BYTES, width * height * 4);
    this.stopWord = new Int32Array(stopBuffer, 0, 1);
  }

  /** A new surface. Pass the previous surface's `stopBuffer` when replacing one. */
  static allocate(width: number, height: number, stopBuffer = new SharedArrayBuffer(4)): SharedSurface {
    return new SharedSurface(new SharedArrayBuffer(CONTROL_BYTES + width * height * 4), width, height, stopBuffer);
  }

  // STOP

  requestStop(): void {
    Atomics.store(this.stopWord, 0, 1);
    Atomics.notify(this.stopWord, 0);
  }

  clearStop(): void {
    Atomics.store(this.stopWord, 0, 0);
  }

  get stopRequested(): boolean {
    return Atomics.load(this.stopWord, 0) !== 0;
  }

  /** Worker only. Sleeps until the time passes or STOP wakes it. */
  sleep(milliseconds: number): void {
    if (milliseconds > 0) Atomics.wait(this.stopWord, 0, 0, milliseconds);
  }

  // Frame publication

  /** Worker only. Makes a region of already-written pixels eligible for display. */
  publish(rect: DirtyRect): void {
    this.lock();
    const c = this.control;
    if (c[Word.HasDirty]) {
      c[Word.DirtyX0] = Math.min(c[Word.DirtyX0]!, rect.x0);
      c[Word.DirtyY0] = Math.min(c[Word.DirtyY0]!, rect.y0);
      c[Word.DirtyX1] = Math.max(c[Word.DirtyX1]!, rect.x1);
      c[Word.DirtyY1] = Math.max(c[Word.DirtyY1]!, rect.y1);
    } else {
      c[Word.HasDirty] = 1;
      c[Word.DirtyX0] = rect.x0;
      c[Word.DirtyY0] = rect.y0;
      c[Word.DirtyX1] = rect.x1;
      c[Word.DirtyY1] = rect.y1;
    }
    this.unlock();
    Atomics.add(this.control, Word.Publishes, 1);
  }

  /** Interface only. Claims the region waiting to be displayed, if any. */
  takeDirty(): DirtyRect | undefined {
    if (Atomics.load(this.control, Word.HasDirty) === 0) return undefined;
    this.lock();
    const c = this.control;
    const rect = { x0: c[Word.DirtyX0]!, y0: c[Word.DirtyY0]!, x1: c[Word.DirtyX1]!, y1: c[Word.DirtyY1]! };
    c[Word.HasDirty] = 0;
    this.unlock();
    return rect;
  }

  /** How many frames the worker has published. */
  get publishCount(): number {
    return Atomics.load(this.control, Word.Publishes);
  }

  // Turtle

  writeTurtle(pose: TurtlePose): void {
    Atomics.store(this.control, Word.TurtleX, Math.round(pose.x * FIXED_POINT));
    Atomics.store(this.control, Word.TurtleY, Math.round(pose.y * FIXED_POINT));
    Atomics.store(this.control, Word.TurtleHeading, Math.round(pose.heading * FIXED_POINT));
    Atomics.store(this.control, Word.TurtleVisible, pose.visible ? 1 : 0);
  }

  readTurtle(): TurtlePose {
    return {
      x: Atomics.load(this.control, Word.TurtleX) / FIXED_POINT,
      y: Atomics.load(this.control, Word.TurtleY) / FIXED_POINT,
      heading: Atomics.load(this.control, Word.TurtleHeading) / FIXED_POINT,
      visible: Atomics.load(this.control, Word.TurtleVisible) !== 0,
    };
  }

  /** The critical sections are a few instructions, so a spin is cheapest. */
  private lock(): void {
    while (Atomics.compareExchange(this.control, Word.Lock, 0, 1) !== 0);
  }

  private unlock(): void {
    Atomics.store(this.control, Word.Lock, 0);
  }
}

// SPDX-License-Identifier: Apache-2.0
import { packRgb, type Rgb, unpackColor } from './color';
import type { Drawing, TurtleView } from './drawing';

/**
 * What the interface shows besides the pixels, shared between the engine
 * worker and the interface without messages:
 * - the worker writes the turtles, grid, axes, size and animation flag
 *   after each slice, under a sequence lock, so the interface never reads a
 *   half-written frame;
 * - the interface writes the zoom and the visible zone, which `zoom` and
 *   `zonesize` read synchronously, and a request to leave animation mode
 *   when the camera icon is clicked.
 */

/** 32-bit words at the start of the buffer. */
const Int = {
  Sequence: 0,
  LeaveAnimation: 1,
  /** Counts `setzoom` requests; the interface copies it to `ZoomApplied` once the zoom is in effect. */
  ZoomRequests: 2,
  ZoomApplied: 3,
} as const;
const INT_WORDS = 4;

/** 64-bit fields after the words. */
const Field = {
  Zoom: 2,
  RequestedZoom: 3,
  ZoneX0: 4,
  ZoneY0: 5,
  ZoneX1: 6,
  ZoneY1: 7,
  LogicalWidth: 8,
  LogicalHeight: 9,
  Animation: 10,
  GridWidth: 11,
  GridHeight: 12,
  GridColor: 13,
  XAxis: 14,
  YAxis: 15,
  AxisColor: 16,
  Active: 17,
  TurtleCount: 18,
  Capacity: 19,
  FirstTurtle: 24,
} as const;
/** How long `setzoom` waits for the interface to apply the zoom, so that `zonesize` after it is current. */
const ZOOM_WAIT_MS = 200;

const STRIDE = 6;

export interface DisplaySnapshot {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly animation: boolean;
  readonly grid: readonly [number, number] | undefined;
  readonly gridColor: Rgb;
  readonly xAxis: number | undefined;
  readonly yAxis: number | undefined;
  readonly axisColor: Rgb;
  readonly active: number;
  readonly turtles: readonly TurtleView[];
}

export class DisplayTable {
  private readonly ints: Int32Array<SharedArrayBuffer>;
  private readonly values: Float64Array<SharedArrayBuffer>;

  constructor(readonly buffer: SharedArrayBuffer) {
    this.ints = new Int32Array(buffer, 0, INT_WORDS);
    this.values = new Float64Array(buffer);
  }

  /** A table for up to `capacity` turtles, with the zoom and zone of `previous` if given. */
  static allocate(capacity: number, previous?: DisplayTable): DisplayTable {
    const table = new DisplayTable(new SharedArrayBuffer((Field.FirstTurtle + capacity * STRIDE) * 8));
    table.values[Field.Capacity] = capacity;
    table.values[Field.RequestedZoom] = Number.NaN;
    if (previous) {
      for (const field of [Field.Zoom, Field.ZoneX0, Field.ZoneY0, Field.ZoneX1, Field.ZoneY1]) {
        table.values[field] = previous.values[field]!;
      }
    } else {
      table.values[Field.Zoom] = 1;
    }
    return table;
  }

  get capacity(): number {
    return this.values[Field.Capacity]!;
  }

  // Worker side

  /** Writes the drawing's state. Returns false if its turtles no longer fit, so a bigger table is needed. */
  write(drawing: Drawing): boolean {
    if (drawing.turtleCount() > this.capacity) return false;
    const { ints, values } = this;
    const grid = drawing.gridCells();
    Atomics.add(ints, Int.Sequence, 1);
    values[Field.LogicalWidth] = drawing.logicalWidthNow();
    values[Field.LogicalHeight] = drawing.logicalHeightNow();
    values[Field.Animation] = drawing.isAnimation() ? 1 : 0;
    values[Field.GridWidth] = grid?.[0] ?? 0;
    values[Field.GridHeight] = grid?.[1] ?? 0;
    values[Field.GridColor] = packRgb(drawing.gridColor());
    values[Field.XAxis] = drawing.xAxisStep() ?? 0;
    values[Field.YAxis] = drawing.yAxisStep() ?? 0;
    values[Field.AxisColor] = packRgb(drawing.axisColor());
    values[Field.Active] = drawing.activeTurtle();
    values[Field.TurtleCount] = drawing.turtleCount();
    let offset: number = Field.FirstTurtle;
    drawing.forEachTurtle((turtle) => {
      values[offset] = turtle.id;
      values[offset + 1] = turtle.x;
      values[offset + 2] = turtle.y;
      values[offset + 3] = turtle.heading;
      values[offset + 4] = turtle.visible ? 1 : 0;
      values[offset + 5] = turtle.shape;
      offset += STRIDE;
    });
    Atomics.add(ints, Int.Sequence, 1);
    return true;
  }

  /** The zoom the interface last applied, or the one `setzoom` just asked for. */
  zoom(): number {
    const requested = this.values[Field.RequestedZoom]!;
    return Number.isNaN(requested) ? this.values[Field.Zoom]! : requested;
  }

  /** Asks the interface for a zoom and waits briefly until it is in effect. */
  requestZoom(zoom: number): void {
    this.values[Field.RequestedZoom] = zoom;
    const request = Atomics.add(this.ints, Int.ZoomRequests, 1) + 1;
    const deadline = Date.now() + ZOOM_WAIT_MS;
    for (;;) {
      const applied = Atomics.load(this.ints, Int.ZoomApplied);
      const left = deadline - Date.now();
      if (applied >= request || left <= 0) return;
      Atomics.wait(this.ints, Int.ZoomApplied, applied, left);
    }
  }

  zone(): readonly [number, number, number, number] {
    const { values } = this;
    return [values[Field.ZoneX0]!, values[Field.ZoneY0]!, values[Field.ZoneX1]!, values[Field.ZoneY1]!];
  }

  /** Whether the camera icon was clicked since the last call; clears the request. */
  takeLeaveAnimation(): boolean {
    return Atomics.exchange(this.ints, Int.LeaveAnimation, 0) !== 0;
  }

  // Interface side

  /** Reads a consistent snapshot, or undefined if the worker kept writing. */
  read(): DisplaySnapshot | undefined {
    const { ints, values } = this;
    for (let attempt = 0; attempt < 4; attempt++) {
      const before = Atomics.load(ints, Int.Sequence);
      if (before % 2 === 1) continue;
      const count = Math.min(values[Field.TurtleCount]!, this.capacity);
      const turtles: TurtleView[] = [];
      for (let i = 0, offset: number = Field.FirstTurtle; i < count; i++, offset += STRIDE) {
        turtles.push({
          id: values[offset]!,
          x: values[offset + 1]!,
          y: values[offset + 2]!,
          heading: values[offset + 3]!,
          visible: values[offset + 4] === 1,
          shape: values[offset + 5]!,
        });
      }
      const snapshot: DisplaySnapshot = {
        logicalWidth: values[Field.LogicalWidth]!,
        logicalHeight: values[Field.LogicalHeight]!,
        animation: values[Field.Animation] === 1,
        grid: values[Field.GridWidth]! > 0 ? [values[Field.GridWidth]!, values[Field.GridHeight]!] : undefined,
        gridColor: unpackColor(values[Field.GridColor]!),
        xAxis: values[Field.XAxis]! > 0 ? values[Field.XAxis]! : undefined,
        yAxis: values[Field.YAxis]! > 0 ? values[Field.YAxis]! : undefined,
        axisColor: unpackColor(values[Field.AxisColor]!),
        active: values[Field.Active]!,
        turtles,
      };
      if (Atomics.load(ints, Int.Sequence) === before) return snapshot;
    }
    return undefined;
  }

  /**
   * The zoom `setzoom` asked for, once, with the request number to pass to
   * `zoomApplied` after applying it and calling `setView`.
   */
  takeRequestedZoom(): { zoom: number; request: number } | undefined {
    const request = Atomics.load(this.ints, Int.ZoomRequests);
    if (request === Atomics.load(this.ints, Int.ZoomApplied)) return undefined;
    const zoom = this.values[Field.RequestedZoom]!;
    this.values[Field.RequestedZoom] = Number.NaN;
    return { zoom, request };
  }

  /** Tells a waiting `setzoom` that its zoom and the new zone are in place. */
  zoomApplied(request: number): void {
    Atomics.store(this.ints, Int.ZoomApplied, request);
    Atomics.notify(this.ints, Int.ZoomApplied);
  }

  /** Records the zoom in use and the visible zone, in drawing coordinates. */
  setView(zoom: number, zone: readonly [number, number, number, number]): void {
    const { values } = this;
    values[Field.Zoom] = zoom;
    [values[Field.ZoneX0], values[Field.ZoneY0], values[Field.ZoneX1], values[Field.ZoneY1]] = zone;
  }

  requestLeaveAnimation(): void {
    Atomics.store(this.ints, Int.LeaveAnimation, 1);
  }
}

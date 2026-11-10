// SPDX-License-Identifier: Apache-2.0
import { blend } from './color';

/**
 * Project-written rasterising (specification section 4.1). Every function
 * writes integer pixel positions computed with plain arithmetic, so the same
 * inputs give the same pixels on every engine and GPU driver.
 *
 * Device coordinates put the centre of pixel (i, j) at (i, j), so a point at
 * x = 500 lies on the centre of pixel column 500.
 */

export interface Raster {
  readonly pixels: Uint32Array;
  readonly width: number;
  readonly height: number;
}

/** A rectangle of pixels, inclusive. */
export interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const emptyRect = (): PixelRect => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

/** How a stroke changes pixels. */
export interface Ink {
  /** The colour painted: the pen colour, or the screen colour when erasing. */
  readonly color: number;
  /** When set, each covered pixel is XORed with this value instead of painted (pen reverse, 4.5). */
  readonly xor: number | undefined;
  /** Width in device pixels, at least 1. */
  readonly width: number;
  readonly round: boolean;
  /** High drawing quality: edges get partial coverage. */
  readonly smooth: boolean;
}

/**
 * Trims the segment to the buffer, so an enormous `fd` costs no more than the
 * pixels it actually touches. Returns undefined if nothing is visible.
 */
function clip(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): [number, number, number, number] | undefined {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: readonly [number, number][] = [
    [-dx, x0],
    [dx, width - 1 - x0],
    [-dy, y0],
    [dy, height - 1 - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return undefined;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return undefined;
        t0 = Math.max(t0, r);
      } else {
        if (r < t0) return undefined;
        t1 = Math.min(t1, r);
      }
    }
  }
  return [Math.round(x0 + t0 * dx), Math.round(y0 + t0 * dy), Math.round(x0 + t1 * dx), Math.round(y0 + t1 * dy)];
}

/**
 * The one-pixel Bresenham line, inclusive of both integer endpoints, clipped
 * to the buffer. With `color` it paints directly, which is the hot path of
 * `fd 1 rt 1`; with a coverage map it records each pixel once.
 */
export function drawLine(
  pixels: Uint32Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  color: number,
  map?: CoverageMap,
): void {
  let x0 = startX;
  let y0 = startY;
  let x1 = endX;
  let y1 = endY;
  const inside = x0 >= 0 && x0 < width && y0 >= 0 && y0 < height && x1 >= 0 && x1 < width && y1 >= 0 && y1 < height;
  if (!inside) {
    const clipped = clip(x0, y0, x1, y1, width, height);
    if (!clipped) return;
    [x0, y0, x1, y1] = clipped;
  }
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const stepX = x0 < x1 ? 1 : -1;
  const stepY = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    if (map) map.add(y0 * width + x0, 1);
    else pixels[y0 * width + x0] = color;
    if (x0 === x1 && y0 === y1) return;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x0 += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y0 += stepY;
    }
  }
}

/**
 * Collects the coverage of several shapes before applying it, so that a
 * reversed circle XORs each pixel once and a smoothed polyline does not
 * darken where its segments overlap.
 */
export class CoverageMap {
  /** Coverage from 0 to 255 per pixel, allocated on first use: one-pixel lines never need it. */
  private coverage: Uint8Array | undefined;
  private readonly touched: number[] = [];

  constructor(private raster: Raster) {}

  /** Follows the drawing buffer when the screen size changes. */
  retarget(raster: Raster): void {
    this.raster = raster;
    this.touched.length = 0;
    this.coverage = undefined;
  }

  add(index: number, amount: number): void {
    const coverage = (this.coverage ??= new Uint8Array(this.raster.width * this.raster.height));
    const level = Math.max(1, Math.round(amount * 255));
    const previous = coverage[index]!;
    if (previous === 0) this.touched.push(index);
    if (level > previous) coverage[index] = level;
  }

  /** Applies and clears the collected coverage, growing `dirty` to cover it. */
  apply(ink: Ink, dirty: PixelRect): void {
    const { pixels, width } = this.raster;
    const { touched } = this;
    const coverage = this.coverage;
    if (!coverage) return;
    for (const index of touched) {
      const amount = coverage[index]! / 255;
      coverage[index] = 0;
      if (ink.xor !== undefined) {
        if (amount >= 0.5) pixels[index] = (pixels[index]! ^ ink.xor) >>> 0;
      } else {
        pixels[index] = blend(pixels[index]!, ink.color, amount);
      }
      const x = index % width;
      const y = (index - x) / width;
      if (x < dirty.x0) dirty.x0 = x;
      if (x > dirty.x1) dirty.x1 = x;
      if (y < dirty.y0) dirty.y0 = y;
      if (y > dirty.y1) dirty.y1 = y;
    }
    touched.length = 0;
  }
}

/**
 * Adds the coverage of a stroked segment from (x0, y0) to (x1, y1), in device
 * coordinates, to a coverage map. Normal quality rounds the ends to pixel
 * centres and covers whole pixels; high quality keeps the exact ends and
 * gives edge pixels partial coverage.
 */
export function strokeSegment(map: CoverageMap, raster: Raster, x0: number, y0: number, x1: number, y1: number, ink: Ink): void {
  const { pixels, width: bufferWidth, height: bufferHeight } = raster;
  if (ink.width <= 1 && !ink.smooth) {
    drawLine(pixels, bufferWidth, bufferHeight, Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), 0, map);
    return;
  }

  // An even width is centred between pixels, so that it covers whole pixels on both sides.
  const shift = !ink.smooth && ink.width % 2 === 0 ? -0.5 : 0;
  const ax = (ink.smooth ? x0 : Math.round(x0)) + shift;
  const ay = (ink.smooth ? y0 : Math.round(y0)) + shift;
  const bx = (ink.smooth ? x1 : Math.round(x1)) + shift;
  const by = (ink.smooth ? y1 : Math.round(y1)) + shift;
  const half = ink.width / 2;
  const length = Math.hypot(bx - ax, by - ay);
  const ux = length === 0 ? 1 : (bx - ax) / length;
  const uy = length === 0 ? 0 : (by - ay) / length;
  const nx = -uy;
  const ny = ux;
  const reach = half + (ink.smooth ? 1 : 0);

  const top = Math.max(0, Math.floor(Math.min(ay, by) - reach));
  const bottom = Math.min(bufferHeight - 1, Math.ceil(Math.max(ay, by) + reach));
  for (let row = top; row <= bottom; row++) {
    const dy = row - ay;
    // The columns where the square-capped band, which contains the round-capped one, meets this row.
    let low = -Infinity;
    let high = Infinity;
    for (const [coefficient, offset, minimum, maximum] of [
      [ux, dy * uy, -reach, length + reach],
      [nx, dy * ny, -reach, reach],
    ] as const) {
      // minimum <= coefficient * (column - ax) + offset <= maximum
      if (Math.abs(coefficient) < 1e-12) {
        if (offset < minimum || offset > maximum) high = -Infinity;
        continue;
      }
      let from = (minimum - offset) / coefficient;
      let to = (maximum - offset) / coefficient;
      if (from > to) [from, to] = [to, from];
      low = Math.max(low, from + ax);
      high = Math.min(high, to + ax);
    }
    const first = Math.max(0, Math.ceil(low));
    const last = Math.min(bufferWidth - 1, Math.floor(high));
    for (let column = first; column <= last; column++) {
      const px = column - ax;
      const along = px * ux + dy * uy;
      const across = px * nx + dy * ny;
      let distance: number;
      if (ink.round) {
        const clamped = along < 0 ? 0 : along > length ? length : along;
        distance = Math.hypot(along - clamped, across) - half;
      } else {
        distance = Math.max(Math.abs(across) - half, -along - half, along - length - half);
      }
      const amount = ink.smooth ? Math.min(1, Math.max(0, 0.5 - distance)) : distance <= 0 ? 1 : 0;
      if (amount > 0) map.add(row * bufferWidth + column, amount);
    }
  }
}

/** Fills a triangle in a solid colour, sampling pixel centres, growing `dirty` to cover it. */
export function fillTriangle(raster: Raster, points: readonly (readonly [number, number])[], color: number, dirty: PixelRect): void {
  const { pixels, width, height } = raster;
  const ys = points.map((point) => point[1]);
  const top = Math.max(0, Math.ceil(Math.min(...ys)));
  const bottom = Math.min(height - 1, Math.floor(Math.max(...ys)));
  for (let row = top; row <= bottom; row++) {
    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[(i + 1) % 3]!;
      if (row < Math.min(ay, by) || row > Math.max(ay, by)) continue;
      if (ay === by) {
        left = Math.min(left, ax, bx);
        right = Math.max(right, ax, bx);
        continue;
      }
      const x = ax + ((row - ay) * (bx - ax)) / (by - ay);
      if (x < left) left = x;
      if (x > right) right = x;
    }
    const first = Math.max(0, Math.ceil(left));
    const last = Math.min(width - 1, Math.floor(right));
    if (first > last) continue;
    pixels.fill(color, row * width + first, row * width + last + 1);
    dirty.x0 = Math.min(dirty.x0, first);
    dirty.x1 = Math.max(dirty.x1, last);
    dirty.y0 = Math.min(dirty.y0, row);
    dirty.y1 = Math.max(dirty.y1, row);
  }
}

/**
 * Recolours the 4-connected region of pixels that `inside` accepts, starting
 * at (x, y). A scanline fill with an explicit stack, so a large region costs
 * no JavaScript stack. Grows `dirty` to cover the region.
 */
export function floodFill(raster: Raster, x: number, y: number, inside: (pixel: number) => boolean, color: number, dirty: PixelRect): void {
  const { pixels, width, height } = raster;
  if (x < 0 || y < 0 || x >= width || y >= height || !inside(pixels[y * width + x]!)) return;
  const stack: number[] = [x, y];
  while (stack.length > 0) {
    const sy = stack.pop()!;
    const sx = stack.pop()!;
    const rowStart = sy * width;
    if (!inside(pixels[rowStart + sx]!)) continue;
    let left = sx;
    while (left > 0 && inside(pixels[rowStart + left - 1]!)) left--;
    let right = sx;
    while (right < width - 1 && inside(pixels[rowStart + right + 1]!)) right++;
    pixels.fill(color, rowStart + left, rowStart + right + 1);
    if (left < dirty.x0) dirty.x0 = left;
    if (right > dirty.x1) dirty.x1 = right;
    if (sy < dirty.y0) dirty.y0 = sy;
    if (sy > dirty.y1) dirty.y1 = sy;
    for (const next of [sy - 1, sy + 1]) {
      if (next < 0 || next >= height) continue;
      const nextStart = next * width;
      let column = left;
      while (column <= right) {
        if (inside(pixels[nextStart + column]!)) {
          stack.push(column, next);
          while (column <= right && inside(pixels[nextStart + column]!)) column++;
        } else {
          column++;
        }
      }
    }
  }
}

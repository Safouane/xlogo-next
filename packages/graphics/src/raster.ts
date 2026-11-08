// SPDX-License-Identifier: Apache-2.0

/**
 * Project-written line rasteriser (specification section 4.1): it writes only
 * integer pixel coordinates into a plain array, so identical inputs give
 * identical pixels on every engine and GPU driver.
 */

export function packColor(r: number, g: number, b: number): number {
  return ((255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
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

/** Draws a one-pixel Bresenham line, inclusive of both integer endpoints. */
export function drawLine(
  pixels: Uint32Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  color: number,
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
    pixels[y0 * width + x0] = color;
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

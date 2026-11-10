// SPDX-License-Identifier: Apache-2.0
import type { Drawing, DrawingSurface, DrawingView } from './drawing';
import type { PixelRect, Raster } from './raster';

/** A drawing surface in ordinary memory, for tests and headless rendering. */
export class MemorySurface implements DrawingSurface {
  raster: Raster;
  /** Every region presented, in order. */
  readonly presented: (PixelRect | undefined)[] = [];
  lastView: DrawingView | undefined;

  constructor(width: number, height: number) {
    this.raster = { pixels: new Uint32Array(width * height), width, height };
  }

  resize(width: number, height: number): Raster {
    this.raster = { pixels: new Uint32Array(width * height), width, height };
    return this.raster;
  }

  present(dirty: PixelRect | undefined, drawing: Drawing): void {
    this.presented.push(dirty);
    this.lastView = drawing.view();
  }
}

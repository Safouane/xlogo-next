// SPDX-License-Identifier: Apache-2.0
import { drawLine, packColor } from './raster';
import type { SharedSurface } from './surface';

const WHITE = packColor(255, 255, 255);
const BLACK = packColor(0, 0, 0);

/**
 * One turtle drawing on the shared surface. Logical coordinates have the
 * origin at the centre and y upward; the buffer is logical size times the
 * device pixel ratio.
 */
export class TurtleWorld {
  private x = 0;
  private y = 0;
  private heading = 0;
  private penDown = true;
  private visible = true;
  private color = BLACK;
  private animation = false;

  /** Pending dirty region in device pixels, not yet published. */
  private dirtyX0 = Number.MAX_SAFE_INTEGER;
  private dirtyY0 = Number.MAX_SAFE_INTEGER;
  private dirtyX1 = -1;
  private dirtyY1 = -1;

  constructor(
    private readonly surface: SharedSurface,
    private readonly logicalWidth: number,
    private readonly logicalHeight: number,
    private readonly pixelRatio: number,
  ) {}

  forward(distance: number): void {
    const radians = (this.heading * Math.PI) / 180;
    this.moveTo(this.x + distance * Math.sin(radians), this.y + distance * Math.cos(radians));
  }

  right(degrees: number): void {
    this.heading = (((this.heading + degrees) % 360) + 360) % 360;
  }

  home(): void {
    this.moveTo(0, 0);
    this.heading = 0;
  }

  setPenDown(down: boolean): void {
    this.penDown = down;
  }

  setPenColor(r: number, g: number, b: number): void {
    this.color = packColor(r, g, b);
  }

  setTurtleVisible(visible: boolean): void {
    this.visible = visible;
  }

  setAnimation(on: boolean): void {
    if (this.animation && !on) this.flush();
    this.animation = on;
  }

  /** Clears the drawing and returns the turtle to its starting state. */
  clearScreen(): void {
    this.wash();
    this.x = 0;
    this.y = 0;
    this.heading = 0;
    this.penDown = true;
    this.color = BLACK;
  }

  /** Clears the drawing and leaves the turtle in place. */
  wash(): void {
    this.surface.pixels.fill(WHITE);
    this.markDirty(0, 0, this.surface.width - 1, this.surface.height - 1);
  }

  repaint(): void {
    this.flush();
  }

  /** Publishes finished drawing to the interface, unless in animation mode. */
  publishIfLive(): void {
    if (!this.animation) this.flush();
  }

  private flush(): void {
    this.surface.writeTurtle({ x: this.x, y: this.y, heading: this.heading, visible: this.visible });
    if (this.dirtyX1 < 0) return;
    this.surface.publish({
      x0: this.dirtyX0,
      y0: this.dirtyY0,
      x1: this.dirtyX1 + 1,
      y1: this.dirtyY1 + 1,
    });
    this.dirtyX0 = this.dirtyY0 = Number.MAX_SAFE_INTEGER;
    this.dirtyX1 = this.dirtyY1 = -1;
  }

  private moveTo(x: number, y: number): void {
    if (this.penDown) {
      const { width, height, pixels } = this.surface;
      const x0 = this.deviceX(this.x);
      const y0 = this.deviceY(this.y);
      const x1 = this.deviceX(x);
      const y1 = this.deviceY(y);
      drawLine(pixels, width, height, x0, y0, x1, y1, this.color);
      this.markDirty(
        Math.max(0, Math.min(x0, x1)),
        Math.max(0, Math.min(y0, y1)),
        Math.min(width - 1, Math.max(x0, x1)),
        Math.min(height - 1, Math.max(y0, y1)),
      );
    }
    this.x = x;
    this.y = y;
  }

  private deviceX(x: number): number {
    return Math.round((x + this.logicalWidth / 2) * this.pixelRatio);
  }

  private deviceY(y: number): number {
    return Math.round((this.logicalHeight / 2 - y) * this.pixelRatio);
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number): void {
    if (x1 < x0 || y1 < y0) return;
    if (x0 < this.dirtyX0) this.dirtyX0 = x0;
    if (y0 < this.dirtyY0) this.dirtyY0 = y0;
    if (x1 > this.dirtyX1) this.dirtyX1 = x1;
    if (y1 > this.dirtyY1) this.dirtyY1 = y1;
  }
}

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { drawLine, packColor, SharedSurface, TurtleWorld } from '../src/index';

const INK = packColor(0, 0, 0);

function plotted(pixels: Uint32Array, width: number): [number, number][] {
  const points: [number, number][] = [];
  pixels.forEach((value, index) => {
    if (value === INK) points.push([index % width, Math.floor(index / width)]);
  });
  return points;
}

describe('drawLine', () => {
  it('fills both endpoints of a diagonal', () => {
    const pixels = new Uint32Array(25);
    drawLine(pixels, 5, 5, 0, 0, 4, 4, INK);
    expect(plotted(pixels, 5)).toEqual([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]);
  });

  it('draws the same pixels in a known shallow line', () => {
    const pixels = new Uint32Array(8 * 4);
    drawLine(pixels, 8, 4, 0, 0, 7, 3, INK);
    expect(plotted(pixels, 8)).toEqual([[0, 0], [1, 0], [2, 1], [3, 1], [4, 2], [5, 2], [6, 3], [7, 3]]);
  });

  it('never writes outside the buffer', () => {
    const backing = new Uint32Array(100 + 2);
    const pixels = new Uint32Array(backing.buffer, 4, 100);
    drawLine(pixels, 10, 10, -500, 5, 500, 5, INK);
    drawLine(pixels, 10, 10, 5, -500, 5, 500, INK);
    expect(backing[0]).toBe(0);
    expect(backing[101]).toBe(0);
    expect(plotted(pixels, 10)).toHaveLength(19);
  });

  it('does nothing for a line wholly outside', () => {
    const pixels = new Uint32Array(100);
    drawLine(pixels, 10, 10, -5, -5, -1, 50, INK);
    expect(plotted(pixels, 10)).toHaveLength(0);
  });

  it('copes with an enormous distance quickly', () => {
    const pixels = new Uint32Array(100);
    const started = performance.now();
    drawLine(pixels, 10, 10, 5, 5, 5e12, 5, INK);
    expect(performance.now() - started).toBeLessThan(50);
    expect(plotted(pixels, 10)).toHaveLength(5);
  });
});

describe('SharedSurface', () => {
  it('merges published regions until they are taken', () => {
    const surface = SharedSurface.allocate(10, 10);
    expect(surface.takeDirty()).toBeUndefined();
    surface.publish({ x0: 2, y0: 3, x1: 4, y1: 5 });
    surface.publish({ x0: 1, y0: 4, x1: 3, y1: 9 });
    expect(surface.takeDirty()).toEqual({ x0: 1, y0: 3, x1: 4, y1: 9 });
    expect(surface.takeDirty()).toBeUndefined();
    expect(surface.publishCount).toBe(2);
  });

  it('carries STOP', () => {
    const surface = SharedSurface.allocate(1, 1);
    expect(surface.stopRequested).toBe(false);
    surface.requestStop();
    expect(surface.stopRequested).toBe(true);
    surface.clearStop();
    expect(surface.stopRequested).toBe(false);
  });
});

describe('TurtleWorld', () => {
  function world(): { surface: SharedSurface; turtle: TurtleWorld } {
    const surface = SharedSurface.allocate(101, 101);
    return { surface, turtle: new TurtleWorld(surface, 100, 100, 1) };
  }

  it('moves up at heading 0 and right after turning clockwise', () => {
    const { surface, turtle } = world();
    turtle.forward(10);
    turtle.right(90);
    turtle.forward(5);
    turtle.publishIfLive();
    const pose = surface.readTurtle();
    expect(pose.x).toBeCloseTo(5, 2);
    expect(pose.y).toBeCloseTo(10, 2);
    expect(pose.heading).toBe(90);
  });

  it('draws upward from the centre', () => {
    const { surface, turtle } = world();
    turtle.forward(10);
    expect(surface.pixels[40 * 101 + 50]).toBe(INK);
    expect(surface.pixels[39 * 101 + 50]).toBe(0);
  });

  it('holds back frames in animation mode until repaint', () => {
    const { surface, turtle } = world();
    turtle.setAnimation(true);
    turtle.forward(10);
    turtle.publishIfLive();
    expect(surface.takeDirty()).toBeUndefined();
    turtle.repaint();
    expect(surface.takeDirty()).toEqual({ x0: 50, y0: 40, x1: 51, y1: 51 });
  });

  it('does not draw with the pen up', () => {
    const { surface, turtle } = world();
    turtle.setPenDown(false);
    turtle.forward(10);
    expect(surface.pixels.every((value) => value === 0)).toBe(true);
  });
});

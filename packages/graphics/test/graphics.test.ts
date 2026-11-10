// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { Drawing, DrawingError, drawLine, MemorySurface, packColor, packRgb, SharedSurface, unpackColor } from '../src/index';

const INK = packColor(0, 0, 0);
const WHITE = packColor(255, 255, 255);
const RED = packColor(255, 0, 0);

function plotted(pixels: Uint32Array, width: number, color = INK): [number, number][] {
  const points: [number, number][] = [];
  pixels.forEach((value, index) => {
    if (value === color) points.push([index % width, Math.floor(index / width)]);
  });
  return points;
}

/** A 100 by 100 drawing at ratio 1: the origin is pixel (50, 50). */
function world(options: ConstructorParameters<typeof Drawing>[1] = {}): { surface: MemorySurface; drawing: Drawing } {
  const ratio = options.ratio ?? 1;
  const surface = new MemorySurface(Math.round(100 * ratio), Math.round(100 * ratio));
  return { surface, drawing: new Drawing(surface, { logicalWidth: 100, logicalHeight: 100, ...options }) };
}

const pixel = (surface: MemorySurface, x: number, y: number): number => surface.raster.pixels[y * surface.raster.width + x]!;
const inked = (surface: MemorySurface, color = INK): [number, number][] => plotted(surface.raster.pixels, surface.raster.width, color);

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

describe('motion', () => {
  it('starts white, moves up at heading 0 and right after turning clockwise', () => {
    const { surface, drawing } = world();
    expect(pixel(surface, 0, 0)).toBe(WHITE);
    drawing.forward(10);
    drawing.right(90);
    drawing.forward(5);
    expect(drawing.position()[0]).toBeCloseTo(5, 10);
    expect(drawing.position()[1]).toBeCloseTo(10, 10);
    expect(drawing.heading()).toBe(90);
    expect(pixel(surface, 50, 40)).toBe(INK);
    expect(pixel(surface, 55, 40)).toBe(INK);
  });

  it('does not draw with the pen up, and goes home with heading 0', () => {
    const { surface, drawing } = world();
    drawing.setPenDown(false);
    drawing.setPosition(20, 30);
    drawing.setHeading(-90);
    expect(drawing.heading()).toBe(270);
    expect(inked(surface)).toEqual([]);
    drawing.setPenDown(true);
    drawing.home();
    expect(drawing.position()).toEqual([0, 0]);
    expect(drawing.heading()).toBe(0);
    expect(inked(surface).length).toBeGreaterThan(30);
  });

  it('measures towards and distance', () => {
    const { drawing } = world();
    expect(drawing.towards(10, 10)).toBeCloseTo(45, 10);
    expect(drawing.towards(0, -5)).toBe(180);
    expect(drawing.towards(-1, 0)).toBe(270);
    expect(drawing.distance(3, 4)).toBe(5);
  });

  it('holds back frames in animation mode until repaint', () => {
    const { surface, drawing } = world();
    drawing.publishIfLive();
    drawing.setAnimation(true);
    drawing.forward(10);
    drawing.publishIfLive();
    expect(surface.presented).toHaveLength(1);
    drawing.repaint();
    expect(surface.presented[1]).toEqual({ x0: 50, y0: 40, x1: 50, y1: 50 });
  });
});

describe('pens', () => {
  it('draws in the pen colour and erases in the screen colour', () => {
    const { surface, drawing } = world();
    drawing.setPenColor([255, 0, 0]);
    drawing.forward(10);
    expect(pixel(surface, 50, 45)).toBe(RED);
    drawing.setPenMode('erase');
    drawing.forward(-10);
    expect(pixel(surface, 50, 45)).toBe(WHITE);
  });

  it('reverses with XOR, so the background shows the pen colour and a second pass restores it', () => {
    const { surface, drawing } = world();
    drawing.setPenColor([255, 0, 0]);
    drawing.setPenMode('reverse');
    drawing.forward(10);
    expect(pixel(surface, 50, 45)).toBe(RED);
    drawing.forward(-10);
    expect(pixel(surface, 50, 45)).toBe(WHITE);
  });

  it('draws thick lines with square ends', () => {
    const { surface, drawing } = world();
    drawing.setPenWidth(3);
    drawing.right(90);
    drawing.forward(10);
    const points = inked(surface);
    expect(Math.min(...points.map(([x]) => x))).toBe(49);
    expect(Math.max(...points.map(([x]) => x))).toBe(61);
    expect(new Set(points.map(([, y]) => y))).toEqual(new Set([49, 50, 51]));
    expect(points).toHaveLength(13 * 3);
  });

  it('covers whole pixels with an even width', () => {
    const { surface, drawing } = world();
    drawing.setPenWidth(2);
    drawing.right(90);
    drawing.forward(10);
    expect(new Set(inked(surface).map(([, y]) => y))).toEqual(new Set([49, 50]));
  });

  it('rounds the ends with the round pen shape', () => {
    const { surface, drawing } = world();
    drawing.setPenWidth(5);
    drawing.setPenShape(1);
    drawing.dot(0, 0);
    const points = inked(surface);
    expect(points).toContainEqual([50, 48]);
    expect(points).not.toContainEqual([48, 48]);
    expect(drawing.penShape()).toBe(1);
  });

  it('scales the pen width with the device pixel ratio', () => {
    const { surface, drawing } = world({ ratio: 2 });
    drawing.right(90);
    drawing.forward(10);
    expect(new Set(inked(surface).map(([, y]) => y)).size).toBe(2);
  });

  it('smooths edges at high quality with partial coverage', () => {
    const { surface, drawing } = world();
    drawing.setQuality(1);
    drawing.setPosition(0, 0);
    drawing.setPenDown(false);
    drawing.setPosition(-20, -20.5);
    drawing.setPenDown(true);
    drawing.setPosition(20, -20.5);
    const partial = [...surface.raster.pixels].filter((value) => value !== WHITE && value !== INK);
    expect(partial.length).toBeGreaterThan(40);
    expect(unpackColor(pixel(surface, 50, 70))[0]).toBeGreaterThan(100);
  });

  it('caps the pen width at the preference', () => {
    const { drawing } = world({ maxPenWidth: 20 });
    drawing.setPenWidth(50);
    expect(drawing.penWidth()).toBe(20);
  });
});

describe('circles and arcs', () => {
  it('draws a circle around the turtle, which stays put', () => {
    const { surface, drawing } = world();
    drawing.circle(20);
    expect(pixel(surface, 50, 30)).toBe(INK);
    expect(pixel(surface, 70, 50)).toBe(INK);
    expect(pixel(surface, 50, 70)).toBe(INK);
    expect(pixel(surface, 30, 50)).toBe(INK);
    expect(pixel(surface, 50, 50)).toBe(WHITE);
    expect(drawing.position()).toEqual([0, 0]);
  });

  it('draws an arc clockwise between absolute compass headings', () => {
    const at = (heading: number): [number, number] => [
      Math.round(50 + 20 * Math.sin((heading * Math.PI) / 180)),
      Math.round(50 - 20 * Math.cos((heading * Math.PI) / 180)),
    ];
    const sample = (from: number, to: number, turn = 0): number[] => {
      const { surface, drawing } = world();
      drawing.right(turn);
      drawing.arc(20, from, to);
      return [45, 135, 225, 315].map((heading) => pixel(surface, ...at(heading)));
    };
    expect(sample(0, 90)).toEqual([INK, WHITE, WHITE, WHITE]);
    expect(sample(90, 0)).toEqual([WHITE, INK, INK, INK]);
    expect(sample(0, 90, 123)).toEqual([INK, WHITE, WHITE, WHITE]);
  });

  it('reverses a whole circle without double XOR at its joints', () => {
    const { surface, drawing } = world();
    drawing.setPenColor([255, 0, 0]);
    drawing.setPenMode('reverse');
    drawing.circle(20);
    expect(inked(surface, WHITE).length + inked(surface, RED).length).toBe(100 * 100);
    expect(pixel(surface, 50, 30)).toBe(RED);
  });
});

describe('area modes', () => {
  it('lets the turtle leave the area in window mode', () => {
    const { drawing } = world();
    drawing.forward(200);
    expect(drawing.position()[1]).toBe(200);
  });

  it('refuses to leave in fence mode, giving the steps that remain', () => {
    const { drawing } = world();
    drawing.setAreaMode('fence');
    drawing.forward(20);
    try {
      drawing.forward(100);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DrawingError);
      expect((error as DrawingError).logoKey).toBe('error.fence');
      expect((error as DrawingError).detail).toBe('30');
    }
    expect(drawing.position()[1]).toBe(20);
  });

  it('continues from the opposite edge in wrap mode', () => {
    const { surface, drawing } = world();
    drawing.setAreaMode('wrap');
    drawing.forward(70);
    expect(drawing.position()[1]).toBeCloseTo(-30, 10);
    expect(pixel(surface, 50, 5)).toBe(INK);
    expect(pixel(surface, 50, 95)).toBe(INK);
    expect(pixel(surface, 50, 75)).toBe(WHITE);
  });

  it('wraps diagonals and very long moves', () => {
    const { drawing } = world();
    drawing.setAreaMode('wrap');
    drawing.setHeading(45);
    drawing.forward(1e7);
    const [x, y] = drawing.position();
    expect(Math.abs(x)).toBeLessThanOrEqual(50);
    expect(Math.abs(y)).toBeLessThanOrEqual(50);
  });
});

describe('fills', () => {
  function square(drawing: Drawing): void {
    drawing.setPenDown(false);
    drawing.setPosition(-10, -10);
    drawing.setPenDown(true);
    for (const [x, y] of [[10, -10], [10, 10], [-10, 10], [-10, -10]] as const) drawing.setPosition(x, y);
    drawing.setPenDown(false);
    drawing.home();
    drawing.setPenDown(true);
  }

  it('fills the connected region under the turtle', () => {
    const { surface, drawing } = world();
    square(drawing);
    drawing.setPenColor([255, 0, 0]);
    drawing.fill();
    expect(inked(surface, RED)).toHaveLength(19 * 19);
    expect(pixel(surface, 20, 20)).toBe(WHITE);
  });

  it('fills a zone up to the pen colour', () => {
    const { surface, drawing } = world();
    square(drawing);
    drawing.setPenDown(false);
    drawing.setPosition(3, 0);
    drawing.setPenDown(true);
    drawing.forward(5);
    drawing.setPenDown(false);
    drawing.setPosition(-3, 0);
    drawing.setPenDown(true);
    drawing.fillZone();
    expect(inked(surface)).toHaveLength(21 * 21);
  });

  it('does nothing with the pen up or on the target colour', () => {
    const { surface, drawing } = world();
    drawing.setPenDown(false);
    drawing.fill();
    drawing.setPenDown(true);
    drawing.setPenColor([255, 255, 255]);
    drawing.fill();
    expect(inked(surface, WHITE)).toHaveLength(100 * 100);
  });

  it('fills a triangle fan while fillpolygon draws', () => {
    const { surface, drawing } = world();
    drawing.beginPolygon();
    drawing.setPosition(20, 0);
    drawing.setPosition(20, 20);
    drawing.setPosition(0, 20);
    drawing.endPolygon();
    expect(pixel(surface, 60, 40)).toBe(INK);
    expect(pixel(surface, 55, 35)).toBe(INK);
    expect(pixel(surface, 45, 40)).toBe(WHITE);
  });

  it('reads pixels with findcolor', () => {
    const { drawing } = world();
    drawing.setPenColor([1, 2, 3]);
    drawing.forward(10);
    expect(drawing.findColor(0, 5)).toEqual([1, 2, 3]);
    expect(drawing.findColor(5, 5)).toEqual([255, 255, 255]);
    expect(() => drawing.findColor(500, 0)).toThrow(DrawingError);
  });
});

describe('screen', () => {
  it('keeps the drawing when the screen colour changes', () => {
    const { surface, drawing } = world();
    drawing.forward(10);
    drawing.setScreenColor([0, 0, 255]);
    expect(pixel(surface, 0, 0)).toBe(packRgb([0, 0, 255]));
    expect(pixel(surface, 50, 45)).toBe(INK);
  });

  it('clears and returns every turtle home on clearscreen, and keeps them on wash', () => {
    const { surface, drawing } = world();
    drawing.forward(10);
    drawing.right(45);
    drawing.wash();
    expect(inked(surface)).toEqual([]);
    expect(drawing.position()[1]).toBe(10);
    drawing.clearScreen();
    expect(drawing.position()).toEqual([0, 0]);
    expect(drawing.heading()).toBe(0);
  });

  it('changes the screen size, clearing the drawing, and refuses oversize', () => {
    const { surface, drawing } = world({ maxDevicePixels: 300 * 300 });
    drawing.forward(10);
    drawing.setScreenSize(200, 100);
    expect(surface.raster.width).toBe(200);
    expect(drawing.screenSize()).toEqual([200, 100]);
    expect(inked(surface)).toEqual([]);
    drawing.forward(10);
    expect(pixel(surface, 100, 35)).toBe(INK);
    expect(() => drawing.setScreenSize(1000, 1000)).toThrow(DrawingError);
  });

  it('restores the defaults on resetall', () => {
    const { surface, drawing } = world();
    drawing.setPenColor([255, 0, 0]);
    drawing.setScreenColor([0, 0, 0]);
    drawing.setPenWidth(4);
    drawing.setTurtle(3);
    drawing.setAnimation(true);
    drawing.setAreaMode('wrap');
    drawing.resetAll();
    expect(drawing.penColor()).toEqual([0, 0, 0]);
    expect(drawing.screenColor()).toEqual([255, 255, 255]);
    expect(drawing.penWidth()).toBe(1);
    expect(drawing.turtleNumbers()).toEqual([0]);
    expect(drawing.isAnimation()).toBe(false);
    expect(drawing.areaMode()).toBe('window');
    expect(drawing.screenSize()).toEqual([1000, 1000]);
    expect(surface.raster.width).toBe(1000);
  });
});

describe('text', () => {
  it('draws labels in the pen colour and measures them', () => {
    const { surface, drawing } = world();
    drawing.label('ab');
    expect(inked(surface).length).toBeGreaterThan(0);
    expect(drawing.labelLength('abc')).toBe(Math.round(3 * 12 * 0.6));
    drawing.setFontSize(20);
    expect(drawing.fontSize()).toBe(20);
  });

  it('lists fonts only when a program first needs them, and once', () => {
    let calls = 0;
    const { drawing } = world({
      defaultFont: 'Segoe UI',
      loadFonts: () => {
        calls++;
        return { fonts: ['Arial', 'Segoe UI'], defaultFont: 'Segoe UI' };
      },
    });
    drawing.label('x');
    drawing.labelLength('x');
    expect(calls).toBe(0);
    expect(drawing.fontName()).toEqual([1, 'Segoe UI']);
    drawing.setFontName(0);
    expect(calls).toBe(1);
  });

  it('numbers fonts from the sorted list', () => {
    const { drawing } = world({ fonts: ['Arial', 'Calibri', 'Segoe UI'], defaultFont: 'Segoe UI' });
    expect(drawing.fontName()).toEqual([2, 'Segoe UI']);
    drawing.setFontName(0);
    expect(drawing.fontName()).toEqual([0, 'Arial']);
    expect(() => drawing.setFontName(3)).toThrow(DrawingError);
  });
});

describe('multiple turtles', () => {
  it('creates turtles hidden at the origin, each with its own state', () => {
    const { drawing } = world();
    drawing.forward(10);
    drawing.setTurtle(2);
    expect(drawing.position()).toEqual([0, 0]);
    expect(drawing.isTurtleVisible()).toBe(false);
    drawing.setPenColor([255, 0, 0]);
    drawing.setTurtle(0);
    expect(drawing.position()[1]).toBe(10);
    expect(drawing.penColor()).toEqual([0, 0, 0]);
    expect(drawing.turtleNumbers()).toEqual([0, 2]);
  });

  it('limits turtle numbers to the maximum and erases turtles', () => {
    const { drawing } = world();
    expect(() => drawing.setTurtle(16)).toThrow(DrawingError);
    drawing.setTurtlesMax(30);
    drawing.setTurtle(20);
    drawing.eraseTurtle(20);
    expect(drawing.activeTurtle()).toBe(0);
    expect(drawing.turtleNumbers()).toEqual([0]);
  });
});

describe('images', () => {
  it('draws an image at the turtle and captures regions', () => {
    const { surface, drawing } = world();
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]);
    drawing.drawImage({ width: 2, height: 1, data });
    expect(pixel(surface, 50, 50)).toBe(RED);
    expect(pixel(surface, 51, 50)).toBe(packRgb([0, 0, 255]));
    const captured = drawing.capture([0, -1, 2, 0]);
    expect(captured.width).toBe(2);
    expect(captured.height).toBe(1);
    expect([...captured.data]).toEqual([...data]);
    expect(drawing.capture().width).toBe(100);
  });
});

// SPDX-License-Identifier: Apache-2.0
import { blend, packRgb, type Rgb, unpackColor } from './color';
import {
  CoverageMap,
  drawLine,
  emptyRect,
  fillTriangle,
  floodFill,
  type Ink,
  type PixelRect,
  type Raster,
  strokeSegment,
} from './raster';
import { along, dot as dotProduct, type Frame, frameOf, type Orientation, orientationOf, pitchUp, plane, Projection, rollRight, START_FRAME, turnRight, type Vector } from './space';
import { BoxTextRenderer, type Justify, type TextRenderer } from './text';

/**
 * The 2D turtle world of specification section 4: the drawing area, its
 * turtles and their pens. Logical coordinates have the origin at the centre
 * and y upward; the pixel buffer is the logical size times the device pixel
 * ratio. All drawing goes through project code in `raster.ts`.
 */

export type PenMode = 'paint' | 'erase' | 'reverse';
/** `perspective` is the 3D mode of section 5: the turtle moves in space and the camera projects its lines. */
export type AreaMode = 'window' | 'fence' | 'wrap' | 'perspective';

/** An error the engine reports as a Logo error with this key. */
export class DrawingError extends Error {
  constructor(
    readonly logoKey: 'error.fence' | 'error.screenTooLarge' | 'error.wrongType' | 'error.notAvailable' | 'error.only3d',
    readonly detail: string,
  ) {
    super(`${logoKey}: ${detail}`);
    this.name = 'DrawingError';
  }
}

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** RGBA bytes, row by row. */
  readonly data: Uint8Array | Uint8ClampedArray;
}

/** One turtle as the interface shows it. */
export interface TurtleView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly heading: number;
  readonly visible: boolean;
  readonly shape: number;
}

/** What the interface needs to show the drawing besides its pixels. */
export interface DrawingView {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly active: number;
  readonly turtles: readonly TurtleView[];
  readonly animation: boolean;
  /** Cell size in steps, or undefined when no grid is shown. */
  readonly grid: readonly [number, number] | undefined;
  readonly gridColor: Rgb;
  /** Division in steps, or undefined when that axis is hidden. */
  readonly xAxis: number | undefined;
  readonly yAxis: number | undefined;
  readonly axisColor: Rgb;
}

/** Where the pixels live: a shared buffer in the app, a plain one in tests. */
export interface DrawingSurface {
  readonly raster: Raster;
  /** Replaces the buffer with one of the given device size, all pixels 0. */
  resize(width: number, height: number): Raster;
  /**
   * Makes finished drawing visible. `dirty` is in device pixels and inclusive.
   * Called after every slice of work, so it should read only what it needs
   * from the drawing, such as `activeTurtleView()`, rather than build `view()`.
   */
  present(dirty: PixelRect | undefined, drawing: Drawing): void;
}

/** The zoom and visible zone, which belong to the interface. */
export interface Viewport {
  zoom(): number;
  setZoom(zoom: number): void;
  /** Upper-left and lower-right corners of the visible part, in drawing coordinates. */
  zone(): readonly [number, number, number, number];
}

export interface DrawingOptions {
  readonly logicalWidth?: number;
  readonly logicalHeight?: number;
  readonly ratio?: number;
  readonly text?: TextRenderer;
  /** System font families, sorted, for `setfontname`. */
  readonly fonts?: readonly string[];
  readonly defaultFont?: string;
  /** The maximum pen width preference. */
  readonly maxPenWidth?: number;
  /** The largest buffer `setscreensize` may allocate, in device pixels (decision D3). */
  readonly maxDevicePixels?: number;
  readonly viewport?: Viewport;
  /** Lists the system's font families, sorted, the first time `setfontname` or `fontname` needs them. */
  readonly loadFonts?: () => { readonly fonts: readonly string[]; readonly defaultFont: string };
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
const DEFAULT_SIZE = 1000;
const DEFAULT_TURTLES_MAX = 16;

/**
 * What `resetall` restores (section 4.3), which Preferences can change
 * (8.2): a new start and `resetall` apply them; changing them leaves the
 * current drawing alone.
 */
export interface DrawingDefaults {
  readonly penColor: Rgb;
  readonly screenColor: Rgb;
  /** 0 square, 1 round. */
  readonly penShape: number;
  /** 0 normal, 1 high, 2 low. */
  readonly quality: number;
  readonly turtlesMax: number;
  readonly turtleShape: number;
  readonly width: number;
  readonly height: number;
  /** Cell size of the grid shown at start, or undefined for none. */
  readonly grid: number | undefined;
  readonly gridColor: Rgb;
  /** Step of the axes shown at start, or undefined for none. */
  readonly axes: number | undefined;
  readonly axisColor: Rgb;
  /** The largest pen width; -1 for no limit. */
  readonly maxPenWidth: number;
}

export const STANDARD_DEFAULTS: DrawingDefaults = {
  penColor: BLACK,
  screenColor: WHITE,
  penShape: 0,
  quality: 0,
  turtlesMax: DEFAULT_TURTLES_MAX,
  turtleShape: 0,
  width: DEFAULT_SIZE,
  height: DEFAULT_SIZE,
  grid: undefined,
  gridColor: [192, 192, 192],
  axes: undefined,
  axisColor: [128, 128, 128],
  maxPenWidth: 100,
};
const DEFAULT_FONT_SIZE = 12;
const MAX_WRAP_PIECES = 10_000;
/** The most numbers a 3D recording keeps, six per vertex: about 24 MB at most, inside the 3D memory budget. */
const MAX_SCENE_NUMBERS = 3_000_000;

/** A shape recorded for the 3D viewer (5.3): x, y, z and the pen colour's r, g, b for each vertex. */
export interface SceneShape {
  readonly kind: 'polygon' | 'line' | 'points';
  readonly vertices: readonly number[];
}

/** A label recorded for the 3D viewer between `textstart` and `textend`. */
export interface SceneLabel {
  readonly text: string;
  readonly position: Vector;
  readonly color: Rgb;
  readonly size: number;
}

/** Everything recorded for the 3D viewer. */
export interface Scene {
  readonly shapes: readonly SceneShape[];
  readonly labels: readonly SceneLabel[];
}

class Turtle {
  x = 0;
  y = 0;
  /** Only in perspective mode; 0 otherwise. */
  z = 0;
  heading = 0;
  /** The turtle's axes in perspective mode (5.1); unused in 2D, where `heading` says it all. */
  frame: Frame = START_FRAME;
  penDown = true;
  penMode: PenMode = 'paint';
  color: Rgb = BLACK;
  width = 1;
  round = false;
  shape = 0;

  constructor(
    readonly id: number,
    public visible: boolean,
  ) {}
}

const normaliseHeading = (degrees: number): number => {
  const result = degrees % 360;
  return result < 0 ? result + 360 : result + 0;
};

export class Drawing {
  private surface: DrawingSurface;
  private raster: Raster;
  private readonly coverage: CoverageMap;
  private readonly text: TextRenderer;
  private fonts: readonly string[];
  private defaultFont: string;
  private maxPenWidth: number;
  private defaults: DrawingDefaults = STANDARD_DEFAULTS;
  private readonly maxDevicePixels: number;
  private readonly viewport: Viewport | undefined;
  private loadFonts: DrawingOptions['loadFonts'];
  readonly ratio: number;

  private logicalWidth: number;
  private logicalHeight: number;
  private readonly turtles = new Map<number, Turtle>();
  private turtle: Turtle;
  private turtlesMaximum = DEFAULT_TURTLES_MAX;
  private screen: Rgb = WHITE;
  private quality = 0;
  private area: AreaMode = 'window';
  private readonly projection = new Projection();
  /** Finished shapes and labels for the 3D viewer, and the shapes being recorded (5.3). */
  private recorded: { shapes: SceneShape[]; labels: SceneLabel[] } = { shapes: [], labels: [] };
  private recording: Partial<Record<SceneShape['kind'], number[]>> = {};
  private recordingText = false;
  private sceneNumbers = 0;
  private animation = false;
  private fontSizeValue = DEFAULT_FONT_SIZE;
  private fontIndex: number;
  private justify: Justify = [0, 0];
  private grid: readonly [number, number] | undefined;
  private gridColorValue: Rgb = [192, 192, 192];
  private xAxis: number | undefined;
  private yAxis: number | undefined;
  private axisColorValue: Rgb = [128, 128, 128];
  /** Points of the triangle fan while `fillpolygon` runs, in device coordinates. */
  private polygon: [number, number][] | undefined;
  private zoomWithoutViewport = 1;

  private readonly dirty: PixelRect = emptyRect();
  private ink: Ink | undefined;
  private paintColor = 0;

  constructor(surface: DrawingSurface, options: DrawingOptions = {}) {
    this.surface = surface;
    this.logicalWidth = options.logicalWidth ?? DEFAULT_SIZE;
    this.logicalHeight = options.logicalHeight ?? DEFAULT_SIZE;
    this.ratio = options.ratio ?? 1;
    this.text = options.text ?? new BoxTextRenderer();
    this.fonts = options.fonts ?? [];
    this.defaultFont = options.defaultFont ?? this.fonts[0] ?? 'sans-serif';
    this.fontIndex = Math.max(0, this.fonts.indexOf(this.defaultFont));
    this.maxPenWidth = options.maxPenWidth ?? 100;
    this.maxDevicePixels = options.maxDevicePixels ?? 16_000_000;
    this.viewport = options.viewport;
    this.loadFonts = options.loadFonts;
    this.raster = surface.raster;
    this.coverage = new CoverageMap(this.raster);
    this.turtle = new Turtle(0, true);
    this.turtles.set(0, this.turtle);
    this.clearPixels();
  }

  // Coordinates

  private deviceX(x: number): number {
    return (x + this.logicalWidth / 2) * this.ratio;
  }

  private deviceY(y: number): number {
    return (this.logicalHeight / 2 - y) * this.ratio;
  }

  // Pens

  private currentInk(): Ink {
    if (this.ink) return this.ink;
    const turtle = this.turtle;
    const pen = packRgb(turtle.color);
    const screen = packRgb(this.screen);
    this.ink = {
      color: turtle.penMode === 'erase' ? screen : pen,
      // Reverse XORs with pen and screen, so the background shows the pen colour (decision D6).
      xor: turtle.penMode === 'reverse' ? (pen ^ screen) & 0x00ffffff : undefined,
      width: Math.max(1, Math.round(turtle.width * this.ratio)),
      round: turtle.round,
      smooth: this.quality === 1 && turtle.penMode !== 'reverse',
    };
    this.paintColor = this.ink.color;
    return this.ink;
  }

  private penChanged(): void {
    this.ink = undefined;
  }

  /** Draws a straight line between logical points with the active pen. */
  private line(x0: number, y0: number, x1: number, y1: number): void {
    const ink = this.currentInk();
    const ax = this.deviceX(x0);
    const ay = this.deviceY(y0);
    const bx = this.deviceX(x1);
    const by = this.deviceY(y1);
    if (this.polygon) {
      const start = this.polygon[0]!;
      const previous = this.polygon[this.polygon.length - 1]!;
      fillTriangle(this.raster, [start, previous, [bx, by]], packRgb(this.turtle.color), this.dirty);
      this.polygon.push([bx, by]);
    }
    const { pixels, width, height } = this.raster;
    if (ink.width === 1 && !ink.smooth && ink.xor === undefined) {
      // The hot path: a one-pixel line painted directly.
      const px0 = Math.round(ax);
      const py0 = Math.round(ay);
      const px1 = Math.round(bx);
      const py1 = Math.round(by);
      drawLine(pixels, width, height, px0, py0, px1, py1, this.paintColor);
      this.markDirty(Math.min(px0, px1), Math.min(py0, py1), Math.max(px0, px1), Math.max(py0, py1));
      return;
    }
    strokeSegment(this.coverage, this.raster, ax, ay, bx, by, ink);
    this.coverage.apply(ink, this.dirty);
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number): void {
    const { dirty } = this;
    const { width, height } = this.raster;
    const left = Math.max(0, x0);
    const top = Math.max(0, y0);
    const right = Math.min(width - 1, x1);
    const bottom = Math.min(height - 1, y1);
    if (right < left || bottom < top) return;
    if (left < dirty.x0) dirty.x0 = left;
    if (top < dirty.y0) dirty.y0 = top;
    if (right > dirty.x1) dirty.x1 = right;
    if (bottom > dirty.y1) dirty.y1 = bottom;
  }

  // Motion (6.1)

  forward(distance: number): void {
    if (this.area === 'perspective') {
      this.moveTo3(along(this.position3(), this.turtle.frame.forward, distance));
      return;
    }
    const radians = (this.turtle.heading * Math.PI) / 180;
    this.moveTo(this.turtle.x + distance * Math.sin(radians), this.turtle.y + distance * Math.cos(radians));
  }

  right(degrees: number): void {
    if (this.area === 'perspective') this.turtle.frame = turnRight(this.turtle.frame, degrees);
    else this.turtle.heading = normaliseHeading(this.turtle.heading + degrees);
  }

  home(): void {
    if (this.area === 'perspective') {
      this.moveTo3([0, 0, 0]);
      this.turtle.frame = START_FRAME;
      return;
    }
    this.moveTo(0, 0);
    this.turtle.heading = 0;
  }

  /** In perspective mode, z stays as it is. */
  setPosition(x: number, y: number): void {
    if (this.area === 'perspective') this.moveTo3([x, y, this.turtle.z]);
    else this.moveTo(x, y);
  }

  /** In perspective mode, the heading in the turtle's own plane; roll and pitch stay (decision D3). */
  setHeading(heading: number): void {
    if (this.area === 'perspective') {
      const [roll, pitch] = orientationOf(this.turtle.frame);
      this.turtle.frame = frameOf([roll, pitch, heading]);
    } else {
      this.turtle.heading = normaliseHeading(heading);
    }
  }

  position(): readonly [number, number] {
    return [this.turtle.x + 0, this.turtle.y + 0];
  }

  heading(): number {
    return this.area === 'perspective' ? orientationOf(this.turtle.frame)[2] : this.turtle.heading;
  }

  // 3D (sections 5 and 6.7). The commands check for perspective mode first.

  isPerspective(): boolean {
    return this.area === 'perspective';
  }

  position3(): Vector {
    return [this.turtle.x + 0, this.turtle.y + 0, this.turtle.z + 0];
  }

  setPosition3(x: number, y: number, z: number): void {
    this.moveTo3([x, y, z]);
  }

  rollRight(degrees: number): void {
    this.turtle.frame = rollRight(this.turtle.frame, degrees);
  }

  pitchUp(degrees: number): void {
    this.turtle.frame = pitchUp(this.turtle.frame, degrees);
  }

  orientation(): Orientation {
    return orientationOf(this.turtle.frame);
  }

  setOrientation(orientation: Orientation): void {
    this.turtle.frame = frameOf(orientation);
  }

  /** The heading in the turtle's own plane that points towards the point, as seen from above that plane (decision D3). */
  towards3(x: number, y: number, z: number): number {
    const offset: Vector = [x - this.turtle.x, y - this.turtle.y, z - this.turtle.z];
    const [roll, pitch] = orientationOf(this.turtle.frame);
    const { north, east } = plane([roll, pitch]);
    return normaliseHeading((Math.atan2(dotProduct(offset, east), dotProduct(offset, north)) * 180) / Math.PI);
  }

  distance3(x: number, y: number, z: number): number {
    return Math.hypot(x - this.turtle.x, y - this.turtle.y, z - this.turtle.z);
  }

  dot3(x: number, y: number, z: number): void {
    const point = this.projection.project([x, y, z]);
    if (point) this.dot(point[0], point[1]);
    this.recordPoint([x, y, z]);
  }

  /** Moves the active turtle in space, drawing the projected line if its pen is down, and records the new vertex. */
  private moveTo3(target: Vector): void {
    const turtle = this.turtle;
    if (turtle.penDown) {
      const segment = this.projection.segment(this.position3(), target);
      if (segment) this.line(segment[0][0], segment[0][1], segment[1][0], segment[1][1]);
    }
    [turtle.x, turtle.y, turtle.z] = target;
    this.recordVertex(target);
  }

  /** Where the active turtle shows on the drawing, or undefined if it is behind the camera. */
  private screenPosition(): readonly [number, number] | undefined {
    return this.area === 'perspective' ? this.projection.project(this.position3()) : [this.turtle.x, this.turtle.y];
  }

  // Recording for the 3D viewer (5.3, decision D4)

  /** Starts recording a polygon, a line strip or a point set from the turtle's position. */
  startShape(kind: SceneShape['kind']): void {
    const vertices: number[] = [];
    this.recording[kind] = vertices;
    this.addVertex(vertices, this.position3());
  }

  /** Stores the shape if it has enough vertices: three for a polygon, two for a line, one point. */
  endShape(kind: SceneShape['kind']): void {
    const vertices = this.recording[kind];
    delete this.recording[kind];
    const needed = kind === 'polygon' ? 3 : kind === 'line' ? 2 : 1;
    if (vertices && vertices.length >= needed * 6) this.recorded.shapes.push({ kind, vertices });
  }

  setTextRecording(on: boolean): void {
    this.recordingText = on;
  }

  /** A copy of everything recorded, for `polyview`. */
  scene(): Scene {
    return { shapes: this.recorded.shapes.map((shape) => ({ kind: shape.kind, vertices: [...shape.vertices] })), labels: [...this.recorded.labels] };
  }

  private addVertex(vertices: number[], [x, y, z]: Vector): void {
    if (this.sceneNumbers + 6 > MAX_SCENE_NUMBERS) return;
    const [r, g, b] = this.turtle.color;
    vertices.push(x + 0, y + 0, z + 0, r, g, b);
    this.sceneNumbers += 6;
  }

  private recordVertex(position: Vector): void {
    for (const vertices of Object.values(this.recording)) this.addVertex(vertices, position);
  }

  /** A `dot` adds to a point set being recorded. */
  private recordPoint(position: Vector): void {
    if (this.recording.points) this.addVertex(this.recording.points, position);
  }

  /** Drops the recording and any unfinished shape (decision D4). */
  private clearRecording(): void {
    this.recorded = { shapes: [], labels: [] };
    this.recording = {};
    this.recordingText = false;
    this.sceneNumbers = 0;
  }

  /** How a turtle shows on the drawing: in perspective mode, at its projected place, turned as its nose appears. */
  private shown(turtle: Turtle): TurtleView {
    if (this.area !== 'perspective') return turtle;
    const position: Vector = [turtle.x, turtle.y, turtle.z];
    const at = this.projection.project(position);
    if (!at) return { id: turtle.id, x: 0, y: 0, heading: 0, visible: false, shape: turtle.shape };
    const nose = this.projection.project(along(position, turtle.frame.forward, 10));
    const heading = nose && (nose[0] !== at[0] || nose[1] !== at[1]) ? normaliseHeading((Math.atan2(nose[0] - at[0], nose[1] - at[1]) * 180) / Math.PI) : 0;
    return { id: turtle.id, x: at[0], y: at[1], heading, visible: turtle.visible, shape: turtle.shape };
  }

  /** Moves the active turtle, drawing if its pen is down, by the rules of the area mode (4.2). */
  private moveTo(x: number, y: number): void {
    const turtle = this.turtle;
    if (this.area === 'fence') {
      this.checkFence(x, y);
    } else if (this.area === 'wrap') {
      this.moveWrapped(x, y);
      return;
    }
    if (turtle.penDown) this.line(turtle.x, turtle.y, x, y);
    turtle.x = x;
    turtle.y = y;
  }

  private checkFence(x: number, y: number): void {
    const halfWidth = this.logicalWidth / 2;
    const halfHeight = this.logicalHeight / 2;
    if (Math.abs(x) <= halfWidth && Math.abs(y) <= halfHeight) return;
    const { x: x0, y: y0 } = this.turtle;
    const dx = x - x0;
    const dy = y - y0;
    let t = 1;
    if (dx > 0) t = Math.min(t, (halfWidth - x0) / dx);
    if (dx < 0) t = Math.min(t, (-halfWidth - x0) / dx);
    if (dy > 0) t = Math.min(t, (halfHeight - y0) / dy);
    if (dy < 0) t = Math.min(t, (-halfHeight - y0) / dy);
    const steps = Math.max(0, Math.floor(Math.max(0, t) * Math.hypot(dx, dy)));
    throw new DrawingError('error.fence', String(steps));
  }

  /** In wrap mode a line leaving one edge continues from the opposite edge. */
  private moveWrapped(targetX: number, targetY: number): void {
    const turtle = this.turtle;
    const width = this.logicalWidth;
    const height = this.logicalHeight;
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const wrapInto = (value: number, size: number): number => {
      const shifted = (((value + size / 2) % size) + size) % size;
      return shifted - size / 2;
    };
    let dx = targetX - turtle.x;
    let dy = targetY - turtle.y;
    let x = wrapInto(turtle.x, width);
    let y = wrapInto(turtle.y, height);
    for (let piece = 0; ; piece++) {
      if (piece >= MAX_WRAP_PIECES) {
        x = wrapInto(x + dx, width);
        y = wrapInto(y + dy, height);
        break;
      }
      // A turtle on an edge heading outward continues from the opposite edge.
      if (x >= halfWidth && dx > 0) x -= width;
      if (x <= -halfWidth && dx < 0) x += width;
      if (y >= halfHeight && dy > 0) y -= height;
      if (y <= -halfHeight && dy < 0) y += height;
      let t = 1;
      if (dx > 0) t = Math.min(t, (halfWidth - x) / dx);
      if (dx < 0) t = Math.min(t, (-halfWidth - x) / dx);
      if (dy > 0) t = Math.min(t, (halfHeight - y) / dy);
      if (dy < 0) t = Math.min(t, (-halfHeight - y) / dy);
      const endX = x + dx * t;
      const endY = y + dy * t;
      if (turtle.penDown) this.line(x, y, endX, endY);
      x = endX;
      y = endY;
      if (t >= 1) break;
      dx *= 1 - t;
      dy *= 1 - t;
    }
    turtle.x = x;
    turtle.y = y;
  }

  /** Points on the circle around the turtle at compass headings, clockwise from `from` through `sweep` degrees. */
  private circlePoints(radius: number, from: number, sweep: number): [number, number][] {
    const { x, y } = this.turtle;
    const deviceRadius = Math.abs(radius) * this.ratio;
    const sides = Math.max(12, Math.min(1440, Math.ceil((2 * Math.PI * deviceRadius) / 3)));
    const steps = Math.max(1, Math.ceil((sides * sweep) / 360));
    const points: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const radians = ((from + (sweep * i) / steps) * Math.PI) / 180;
      points.push([this.deviceX(x + radius * Math.sin(radians)), this.deviceY(y + radius * Math.cos(radians))]);
    }
    return points;
  }

  /** Strokes a polyline as one shape, so that reversing XORs each pixel once. */
  private polyline(points: readonly [number, number][]): void {
    if (!this.turtle.penDown) return;
    const ink = this.currentInk();
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      strokeSegment(this.coverage, this.raster, ax, ay, bx, by, ink);
    }
    this.coverage.apply(ink, this.dirty);
  }

  circle(radius: number): void {
    if (this.area === 'perspective') this.arc3(radius, 0, 360);
    else this.polyline(this.circlePoints(radius, 0, 360));
  }

  /** The arc clockwise from compass heading `from` to compass heading `to`; the turtle neither moves nor turns. */
  arc(radius: number, from: number, to: number): void {
    const sweep = normaliseHeading(to - from);
    if (sweep === 0) return;
    if (this.area === 'perspective') this.arc3(radius, normaliseHeading(from), sweep);
    else this.polyline(this.circlePoints(radius, normaliseHeading(from), sweep));
  }

  /** A circle or arc in the turtle's own plane around it, projected; parts behind the camera are left out (decision D3). */
  private arc3(radius: number, from: number, sweep: number): void {
    if (!this.turtle.penDown) return;
    const centre = this.position3();
    const [roll, pitch] = orientationOf(this.turtle.frame);
    const { north, east } = plane([roll, pitch]);
    const sides = Math.max(12, Math.min(1440, Math.ceil((2 * Math.PI * Math.abs(radius) * this.ratio) / 3)));
    const steps = Math.max(1, Math.ceil((sides * sweep) / 360));
    const ink = this.currentInk();
    let previous: Vector | undefined;
    for (let i = 0; i <= steps; i++) {
      const radians = ((from + (sweep * i) / steps) * Math.PI) / 180;
      const point = along(along(centre, east, radius * Math.sin(radians)), north, radius * Math.cos(radians));
      if (previous) {
        const segment = this.projection.segment(previous, point);
        if (segment) {
          const [[ax, ay], [bx, by]] = segment;
          strokeSegment(this.coverage, this.raster, this.deviceX(ax), this.deviceY(ay), this.deviceX(bx), this.deviceY(by), ink);
        }
      }
      previous = point;
    }
    this.coverage.apply(ink, this.dirty);
  }

  /** One point in the pen colour, as wide as the pen. */
  dot(x: number, y: number): void {
    const ink = this.currentInk();
    const dx = this.deviceX(x);
    const dy = this.deviceY(y);
    strokeSegment(this.coverage, this.raster, dx, dy, dx, dy, { ...ink, color: packRgb(this.turtle.color), xor: undefined });
    this.coverage.apply({ ...ink, color: packRgb(this.turtle.color), xor: undefined }, this.dirty);
  }

  towards(x: number, y: number): number {
    return normaliseHeading((Math.atan2(x - this.turtle.x, y - this.turtle.y) * 180) / Math.PI);
  }

  distance(x: number, y: number): number {
    return Math.hypot(x - this.turtle.x, y - this.turtle.y);
  }

  // Pen and turtle appearance (6.2)

  setPenDown(down: boolean): void {
    this.turtle.penDown = down;
  }

  isPenDown(): boolean {
    return this.turtle.penDown;
  }

  /** `penerase`, `penreverse` and `penpaint`, each of which lowers the pen. */
  setPenMode(mode: PenMode): void {
    this.turtle.penMode = mode;
    this.turtle.penDown = true;
    this.penChanged();
  }

  setPenColor(rgb: Rgb): void {
    this.turtle.color = rgb;
    this.penChanged();
  }

  penColor(): Rgb {
    return this.turtle.color;
  }

  /** Changes the background, keeping the drawing: pixels of the old screen colour take the new one. */
  setScreenColor(rgb: Rgb): void {
    const before = packRgb(this.screen);
    const after = packRgb(rgb);
    this.screen = rgb;
    this.penChanged();
    if (before === after) return;
    const { pixels } = this.raster;
    for (let i = 0; i < pixels.length; i++) if (pixels[i] === before) pixels[i] = after;
    this.markDirty(0, 0, this.raster.width - 1, this.raster.height - 1);
  }

  screenColor(): Rgb {
    return this.screen;
  }

  findColor(x: number, y: number): Rgb {
    const column = Math.round(this.deviceX(x));
    const row = Math.round(this.deviceY(y));
    const { pixels, width, height } = this.raster;
    if (column < 0 || row < 0 || column >= width || row >= height) throw new DrawingError('error.wrongType', `${x} ${y}`);
    return unpackColor(pixels[row * width + column]!);
  }

  setPenWidth(width: number): void {
    this.turtle.width = Math.min(this.maxPenWidth, Math.max(0, width));
    this.penChanged();
  }

  penWidth(): number {
    return this.turtle.width;
  }

  /** 0 square, 1 round. */
  setPenShape(shape: number): void {
    this.turtle.round = shape === 1;
    this.penChanged();
  }

  penShape(): number {
    return this.turtle.round ? 1 : 0;
  }

  /** 0 normal, 1 high, 2 low. */
  setQuality(quality: number): void {
    this.quality = quality;
    this.penChanged();
  }

  getQuality(): number {
    return this.quality;
  }

  setShape(shape: number): void {
    this.turtle.shape = shape;
  }

  shape(): number {
    return this.turtle.shape;
  }

  setTurtleVisible(visible: boolean): void {
    this.turtle.visible = visible;
  }

  isTurtleVisible(): boolean {
    return this.turtle.visible;
  }

  private clearPixels(): void {
    this.raster.pixels.fill(packRgb(this.screen));
    this.markDirty(0, 0, this.raster.width - 1, this.raster.height - 1);
  }

  /** Clears the drawing and returns every turtle to the origin, heading 0, pen down in paint mode. */
  clearScreen(): void {
    this.clearPixels();
    for (const turtle of this.turtles.values()) {
      turtle.x = 0;
      turtle.y = 0;
      turtle.z = 0;
      turtle.heading = 0;
      turtle.frame = START_FRAME;
      turtle.penDown = true;
      turtle.penMode = 'paint';
    }
    this.clearRecording();
    this.penChanged();
  }

  /** Clears the drawing and leaves the turtles in place. */
  wash(): void {
    this.clearPixels();
  }

  /** The preferences' defaults (8.2), used from the next `resetall` or start. */
  setDefaults(defaults: DrawingDefaults): void {
    this.defaults = defaults;
    this.maxPenWidth = defaults.maxPenWidth < 0 ? Number.POSITIVE_INFINITY : defaults.maxPenWidth;
  }

  /** Restores the defaults of section 4.3, as the preferences set them, and clears the drawing. */
  resetAll(): void {
    const defaults = this.defaults;
    this.turtles.clear();
    this.turtle = new Turtle(0, true);
    this.turtle.color = defaults.penColor;
    this.turtle.round = defaults.penShape === 1;
    this.turtle.shape = defaults.turtleShape;
    this.turtles.set(0, this.turtle);
    this.turtlesMaximum = defaults.turtlesMax;
    this.screen = defaults.screenColor;
    this.quality = defaults.quality;
    this.area = 'window';
    this.animation = false;
    this.fontSizeValue = DEFAULT_FONT_SIZE;
    this.fontIndex = Math.max(0, this.fonts.indexOf(this.defaultFont));
    this.justify = [0, 0];
    this.grid = defaults.grid === undefined ? undefined : [defaults.grid, defaults.grid];
    this.gridColorValue = defaults.gridColor;
    this.xAxis = defaults.axes;
    this.yAxis = defaults.axes;
    this.axisColorValue = defaults.axisColor;
    this.polygon = undefined;
    this.clearRecording();
    this.penChanged();
    if (this.logicalWidth !== defaults.width || this.logicalHeight !== defaults.height) this.setScreenSize(defaults.width, defaults.height);
    else this.clearPixels();
  }

  // Fills (4.6)

  private canFill(): boolean {
    return this.turtle.penDown;
  }

  /** The pixel under the turtle, projected in perspective mode; undefined behind the camera. */
  private turtlePixel(): [number, number] | undefined {
    const at = this.screenPosition();
    return at ? [Math.round(this.deviceX(at[0])), Math.round(this.deviceY(at[1]))] : undefined;
  }

  /** Recolours the connected region of the colour under the turtle. */
  fill(): void {
    const pixel = this.canFill() ? this.turtlePixel() : undefined;
    if (!pixel) return;
    const [x, y] = pixel;
    const { pixels, width, height } = this.raster;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const target = pixels[y * width + x]!;
    const color = packRgb(this.turtle.color);
    if (target === color) return;
    floodFill(this.raster, x, y, (pixel) => pixel === target, color, this.dirty);
  }

  /** Recolours outward from the turtle until pixels of the pen colour. */
  fillZone(): void {
    const pixel = this.canFill() ? this.turtlePixel() : undefined;
    if (!pixel) return;
    const [x, y] = pixel;
    const color = packRgb(this.turtle.color);
    floodFill(this.raster, x, y, (pixel) => pixel !== color, color, this.dirty);
  }

  /** Starts the triangle fan of `fillpolygon` at the turtle. */
  beginPolygon(): void {
    const [x, y] = this.screenPosition() ?? [this.turtle.x, this.turtle.y];
    this.polygon = [[this.deviceX(x), this.deviceY(y)]];
  }

  endPolygon(): void {
    this.polygon = undefined;
  }

  // Drawing area (6.3)

  /**
   * Entering perspective mode puts every turtle in the plane of the drawing,
   * facing as it did. Leaving it (window, wrap or fence, 4.2) keeps x, y and
   * the heading, and drops z, roll, pitch and the recording (decision D4).
   */
  setAreaMode(mode: AreaMode): void {
    if (mode === 'perspective' && this.area !== 'perspective') {
      for (const turtle of this.turtles.values()) {
        turtle.z = 0;
        turtle.frame = frameOf([0, 0, turtle.heading]);
      }
    } else if (mode !== 'perspective' && this.area === 'perspective') {
      for (const turtle of this.turtles.values()) {
        turtle.heading = orientationOf(turtle.frame)[2];
        turtle.z = 0;
        turtle.frame = START_FRAME;
      }
      this.clearRecording();
    }
    this.area = mode;
  }

  areaMode(): AreaMode {
    return this.area;
  }

  /** Sets the logical size and clears the drawing. Refuses sizes beyond the cap (deliberate change 5). */
  setScreenSize(width: number, height: number): void {
    const deviceWidth = Math.max(1, Math.round(width * this.ratio));
    const deviceHeight = Math.max(1, Math.round(height * this.ratio));
    if (width < 1 || height < 1 || deviceWidth * deviceHeight > this.maxDevicePixels) {
      throw new DrawingError('error.screenTooLarge', `${width} ${height}`);
    }
    this.raster = this.surface.resize(deviceWidth, deviceHeight);
    this.coverage.retarget(this.raster);
    this.logicalWidth = width;
    this.logicalHeight = height;
    this.dirty.x0 = this.dirty.y0 = Infinity;
    this.dirty.x1 = this.dirty.y1 = -Infinity;
    this.clearPixels();
  }

  screenSize(): readonly [number, number] {
    return [this.logicalWidth, this.logicalHeight];
  }

  zoneSize(): readonly [number, number, number, number] {
    if (this.viewport) return this.viewport.zone();
    const halfWidth = this.logicalWidth / 2;
    const halfHeight = this.logicalHeight / 2;
    return [-halfWidth, halfHeight, halfWidth, -halfHeight];
  }

  setZoom(zoom: number): void {
    if (this.viewport) this.viewport.setZoom(zoom);
    else this.zoomWithoutViewport = zoom;
  }

  zoom(): number {
    return this.viewport ? this.viewport.zoom() : this.zoomWithoutViewport;
  }

  setGrid(cellWidth: number, cellHeight: number): void {
    this.grid = [cellWidth, cellHeight];
  }

  stopGrid(): void {
    this.grid = undefined;
  }

  setGridColor(rgb: Rgb): void {
    this.gridColorValue = rgb;
  }

  gridColor(): Rgb {
    return this.gridColorValue;
  }

  isGridShown(): boolean {
    return this.grid !== undefined;
  }

  /** Shows the x axis, the y axis or both, with a division every `step` steps. */
  setAxis(step: number, which: 'both' | 'x' | 'y'): void {
    if (which !== 'y') this.xAxis = step;
    if (which !== 'x') this.yAxis = step;
  }

  stopAxis(): void {
    this.xAxis = undefined;
    this.yAxis = undefined;
  }

  setAxisColor(rgb: Rgb): void {
    this.axisColorValue = rgb;
  }

  axisColor(): Rgb {
    return this.axisColorValue;
  }

  isXAxisShown(): boolean {
    return this.xAxis !== undefined;
  }

  isYAxisShown(): boolean {
    return this.yAxis !== undefined;
  }

  // Animation (4.8)

  setAnimation(on: boolean): void {
    if (this.animation && !on) this.flush();
    this.animation = on;
  }

  isAnimation(): boolean {
    return this.animation;
  }

  repaint(): void {
    this.flush();
  }

  /** Publishes finished drawing to the interface, unless in animation mode. */
  publishIfLive(): void {
    if (!this.animation) this.flush();
  }

  private flush(): void {
    const { dirty } = this;
    const rect = dirty.x1 >= dirty.x0 ? { x0: dirty.x0, y0: dirty.y0, x1: dirty.x1, y1: dirty.y1 } : undefined;
    dirty.x0 = dirty.y0 = Infinity;
    dirty.x1 = dirty.y1 = -Infinity;
    this.surface.present(rect, this);
  }

  /** The active turtle's live state, without copying. Read it before the drawing changes again. */
  activeTurtleView(): TurtleView {
    return this.shown(this.turtle);
  }

  turtleCount(): number {
    return this.turtles.size;
  }

  logicalWidthNow(): number {
    return this.logicalWidth;
  }

  logicalHeightNow(): number {
    return this.logicalHeight;
  }

  gridCells(): readonly [number, number] | undefined {
    return this.grid;
  }

  xAxisStep(): number | undefined {
    return this.xAxis;
  }

  yAxisStep(): number | undefined {
    return this.yAxis;
  }

  /** Visits every turtle's live state, without copying. */
  forEachTurtle(visit: (turtle: TurtleView) => void): void {
    for (const turtle of this.turtles.values()) visit(this.shown(turtle));
  }

  view(): DrawingView {
    return {
      logicalWidth: this.logicalWidth,
      logicalHeight: this.logicalHeight,
      active: this.turtle.id,
      turtles: [...this.turtles.values()].map((turtle) => {
        const view = this.shown(turtle);
        return { id: view.id, x: view.x, y: view.y, heading: view.heading, visible: view.visible, shape: view.shape };
      }),
      animation: this.animation,
      grid: this.grid,
      gridColor: this.gridColorValue,
      xAxis: this.xAxis,
      yAxis: this.yAxis,
      axisColor: this.axisColorValue,
    };
  }

  // Text (6.4)

  private font(): { family: string; size: number } {
    return { family: this.fonts[this.fontIndex] ?? this.defaultFont, size: this.fontSizeValue * this.ratio };
  }

  /** Draws the text at the turtle, turned with its heading, in the pen colour. */
  label(text: string): void {
    if (this.area === 'perspective' && this.recordingText) {
      this.recorded.labels.push({ text, position: this.position3(), color: this.turtle.color, size: this.fontSizeValue });
    }
    const at = this.screenPosition();
    if (!at) return;
    // In perspective mode the text reads upright on the screen (decision D3).
    const mask = this.text.render(text, this.font(), this.area === 'perspective' ? 0 : this.turtle.heading, this.justify);
    const left = Math.round(this.deviceX(at[0]) - mask.anchorX);
    const top = Math.round(this.deviceY(at[1]) - mask.anchorY);
    const ink = this.currentInk();
    const color = ink.color;
    const { pixels, width, height } = this.raster;
    for (let row = 0; row < mask.height; row++) {
      const y = top + row;
      if (y < 0 || y >= height) continue;
      for (let column = 0; column < mask.width; column++) {
        const x = left + column;
        const coverage = mask.alpha[row * mask.width + column]!;
        if (x < 0 || x >= width || coverage === 0) continue;
        const index = y * width + x;
        pixels[index] = ink.xor !== undefined ? (coverage >= 128 ? (pixels[index]! ^ ink.xor) >>> 0 : pixels[index]!) : blend(pixels[index]!, color, coverage / 255);
      }
    }
    this.markDirty(left, top, left + mask.width - 1, top + mask.height - 1);
  }

  /** Width the text would occupy with the current font, in steps. */
  labelLength(text: string): number {
    return this.text.measure(text, this.font()) / this.ratio;
  }

  setFontSize(size: number): void {
    this.fontSizeValue = size;
  }

  fontSize(): number {
    return this.fontSizeValue;
  }

  /**
   * Supplies the system's font families, sorted, which the interface reads
   * after startup. The current font keeps its name if it is in the list.
   */
  setFonts(fonts: readonly string[], defaultFont: string): void {
    const current = this.fonts[this.fontIndex] ?? this.defaultFont;
    this.fonts = fonts;
    this.defaultFont = defaultFont;
    const index = fonts.indexOf(current);
    this.fontIndex = index >= 0 ? index : Math.max(0, fonts.indexOf(defaultFont));
  }

  private ensureFonts(): void {
    const load = this.loadFonts;
    if (!load) return;
    this.loadFonts = undefined;
    const { fonts, defaultFont } = load();
    this.setFonts(fonts, defaultFont);
  }

  /** Font number n from the sorted list of system font families. */
  setFontName(index: number): void {
    this.ensureFonts();
    if (index < 0 || index >= this.fonts.length) throw new DrawingError('error.wrongType', String(index));
    this.fontIndex = index;
  }

  fontName(): readonly [number, string] {
    this.ensureFonts();
    return [this.fontIndex, this.fonts[this.fontIndex] ?? this.defaultFont];
  }

  setFontJustify(horizontal: number, vertical: number): void {
    this.justify = [horizontal, vertical];
  }

  fontJustify(): Justify {
    return this.justify;
  }

  // Multiple turtles (4.7, 6.13)

  /** Activates turtle n, creating it at the origin and hidden if it does not exist. */
  setTurtle(id: number): void {
    if (id < 0 || id >= this.turtlesMaximum) throw new DrawingError('error.wrongType', String(id));
    let turtle = this.turtles.get(id);
    if (!turtle) {
      turtle = new Turtle(id, false);
      this.turtles.set(id, turtle);
    }
    this.turtle = turtle;
    this.penChanged();
  }

  activeTurtle(): number {
    return this.turtle.id;
  }

  turtleNumbers(): number[] {
    return [...this.turtles.keys()].sort((a, b) => a - b);
  }

  /** Deletes a turtle. Deleting the active one activates the lowest remaining, or recreates turtle 0. */
  eraseTurtle(id: number): void {
    if (!this.turtles.delete(id)) return;
    if (this.turtle.id !== id) return;
    const next = this.turtleNumbers()[0];
    if (next === undefined) {
      this.turtle = new Turtle(0, true);
      this.turtles.set(0, this.turtle);
    } else {
      this.turtle = this.turtles.get(next)!;
    }
    this.penChanged();
  }

  setTurtlesMax(maximum: number): void {
    if (maximum < 1) throw new DrawingError('error.wrongType', String(maximum));
    this.turtlesMaximum = maximum;
    for (const id of [...this.turtles.keys()]) if (id >= maximum) this.eraseTurtle(id);
  }

  turtlesMax(): number {
    return this.turtlesMaximum;
  }

  // Images (6.14)

  /** Draws an image with its upper-left corner at the turtle, one image pixel per step. */
  drawImage(image: RgbaImage): void {
    const at = this.screenPosition();
    if (!at) return;
    const left = Math.round(this.deviceX(at[0]));
    const top = Math.round(this.deviceY(at[1]));
    const scaledWidth = Math.round(image.width * this.ratio);
    const scaledHeight = Math.round(image.height * this.ratio);
    const { pixels, width, height } = this.raster;
    for (let row = 0; row < scaledHeight; row++) {
      const y = top + row;
      if (y < 0 || y >= height) continue;
      const sourceRow = Math.min(image.height - 1, Math.floor(row / this.ratio));
      for (let column = 0; column < scaledWidth; column++) {
        const x = left + column;
        if (x < 0 || x >= width) continue;
        const source = (sourceRow * image.width + Math.min(image.width - 1, Math.floor(column / this.ratio))) * 4;
        const alpha = image.data[source + 3]!;
        if (alpha === 0) continue;
        const color = ((255 << 24) | (image.data[source + 2]! << 16) | (image.data[source + 1]! << 8) | image.data[source]!) >>> 0;
        pixels[y * width + x] = alpha === 255 ? color : blend(pixels[y * width + x]!, color, alpha / 255);
      }
    }
    this.markDirty(left, top, left + scaledWidth - 1, top + scaledHeight - 1);
  }

  /**
   * The pixels of a logical rectangle `[xmin ymin xmax ymax]`, or of the
   * whole drawing, as an RGBA image at device resolution.
   */
  capture(area?: readonly [number, number, number, number]): RgbaImage {
    const { pixels, width, height } = this.raster;
    let [left, top, right, bottom] = [0, 0, width - 1, height - 1];
    if (area) {
      const [xmin, ymin, xmax, ymax] = area;
      left = Math.max(0, Math.round(this.deviceX(Math.min(xmin, xmax))));
      right = Math.min(width - 1, Math.round(this.deviceX(Math.max(xmin, xmax))) - 1);
      top = Math.max(0, Math.round(this.deviceY(Math.max(ymin, ymax))));
      bottom = Math.min(height - 1, Math.round(this.deviceY(Math.min(ymin, ymax))) - 1);
      if (right < left || bottom < top) throw new DrawingError('error.wrongType', area.join(' '));
    }
    const imageWidth = right - left + 1;
    const imageHeight = bottom - top + 1;
    const data = new Uint8ClampedArray(imageWidth * imageHeight * 4);
    const view = new Uint32Array(data.buffer);
    for (let row = 0; row < imageHeight; row++) {
      view.set(pixels.subarray((top + row) * width + left, (top + row) * width + right + 1), row * imageWidth);
    }
    return { width: imageWidth, height: imageHeight, data };
  }
}

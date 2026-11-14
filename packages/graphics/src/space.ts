// SPDX-License-Identifier: Apache-2.0

/**
 * The 3D model of section 5: the turtle's orientation (5.1) and the camera
 * that projects the scene onto the drawing (5.2).
 *
 * World axes: x to the right, y up the drawing, z out of the screen towards
 * the viewer. A turtle's frame is three unit vectors in world coordinates:
 * `forward` (its nose), `right` (its right side) and `up` (its back). At the
 * start the turtle faces up the drawing: forward (0, 1, 0), right (1, 0, 0),
 * up (0, 0, 1). A right turn, a right roll and an up pitch turn the frame
 * about the turtle's own up, forward and right axes.
 */

export type Vector = readonly [number, number, number];

export interface Frame {
  readonly forward: Vector;
  readonly right: Vector;
  readonly up: Vector;
}

/** `[roll pitch heading]`, in degrees (5.1). */
export type Orientation = readonly [number, number, number];

export const START_FRAME: Frame = { forward: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1] };

/** Cosine and sine of an angle in degrees, exact at multiples of 90 so that quarter turns leave no rounding noise. */
function cosSin(degrees: number): [number, number] {
  const turns = degrees / 90;
  if (Number.isInteger(turns)) {
    const quarter = ((turns % 4) + 4) % 4;
    return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[quarter]!.slice() as [number, number];
  }
  const radians = (degrees * Math.PI) / 180;
  return [Math.cos(radians), Math.sin(radians)];
}

const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vector, s: number): Vector => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalise = (a: Vector): Vector => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));

/** Turns `a` towards `b` by an angle, where `a` and `b` are perpendicular unit vectors: returns both turned. */
function rotatePair(a: Vector, b: Vector, degrees: number): [Vector, Vector] {
  const [c, s] = cosSin(degrees);
  return [add(scale(a, c), scale(b, s)), add(scale(b, c), scale(a, -s))];
}

/**
 * Keeps the frame square and of unit length after many turns: forward is
 * kept, up is made perpendicular to it, and right follows.
 */
function tidy(frame: Frame): Frame {
  const forward = normalise(frame.forward);
  const up = normalise(add(frame.up, scale(forward, -dot(frame.up, forward))));
  return { forward, up, right: cross(forward, up) };
}

/** A right turn about the turtle's up axis: the nose swings towards its right side. */
export function turnRight(frame: Frame, degrees: number): Frame {
  const [forward, right] = rotatePair(frame.forward, frame.right, degrees);
  return tidy({ forward, right, up: frame.up });
}

/** A right roll about the turtle's forward axis: the right side dips. */
export function rollRight(frame: Frame, degrees: number): Frame {
  const [up, right] = rotatePair(frame.up, frame.right, degrees);
  return tidy({ forward: frame.forward, right, up });
}

/** An up pitch about the turtle's right axis: the nose rises. */
export function pitchUp(frame: Frame, degrees: number): Frame {
  const [forward, up] = rotatePair(frame.forward, frame.up, degrees);
  return tidy({ forward, right: frame.right, up });
}

/** The frame after a right roll, then an up pitch, then a right turn from the start (5.1). */
export function frameOf([roll, pitch, heading]: Orientation): Frame {
  return turnRight(pitchUp(rollRight(START_FRAME, roll), pitch), heading);
}

/** An angle from 0 up to 360, with rounding noise of the last few digits removed. */
function angle(degrees: number): number {
  const rounded = Math.round(degrees * 1e9) / 1e9;
  const result = rounded % 360;
  return result < 0 ? result + 360 : result + 0;
}

const degreesOf = (radians: number): number => (radians * 180) / Math.PI;

/**
 * `[roll pitch heading]` for a frame (decision D2). Many triples give the same
 * frame; this one has pitch from 0 to 90 or from 270 to 360, and roll 0 at
 * pitch 90 or 270, where a roll and a heading turn about the same axis and
 * the heading takes it all. Each angle runs from 0 up to 360, as `heading`
 * does in 2D.
 */
export function orientationOf(frame: Frame): Orientation {
  const { forward, up } = frame;
  // After the roll and the pitch, up is (sin r cos p, -sin p, cos r cos p), and the heading turn keeps it.
  const pitch = degreesOf(Math.asin(Math.max(-1, Math.min(1, -up[1]))));
  const level = Math.hypot(up[0], up[2]) > 1e-9;
  const roll = level ? degreesOf(Math.atan2(up[0], up[2])) : 0;
  const { north, east } = plane([roll, pitch]);
  const heading = degreesOf(Math.atan2(dot(forward, east), dot(forward, north)));
  return [angle(roll), angle(pitch), angle(heading)];
}

/**
 * The turtle's own plane before its heading turn, for a roll and a pitch:
 * `north` is heading 0 and `east` heading 90. Circles, arcs and compass
 * headings in perspective mode lie in this plane (decision D3).
 */
export function plane([roll, pitch]: readonly [number, number]): { north: Vector; east: Vector } {
  const frame = pitchUp(rollRight(START_FRAME, roll), pitch);
  return { north: frame.forward, east: frame.right };
}

/** A point `distance` along a direction from a start. */
export const along = (start: Vector, direction: Vector, distance: number): Vector => add(start, scale(direction, distance));

/** The camera of section 5.2: it looks at the origin, and the projection screen lies halfway between it and the origin. */
export interface Camera {
  readonly position: Vector;
  /** The world direction that points up on the screen. */
  readonly up: Vector;
}

/**
 * The default camera (decision D1, provisional): straight on, 1000 steps out
 * along z, so z = 0 projects at half size. Old XLogo's camera is not straight
 * on (item C6); this constant changes once C6 is settled.
 */
export const DEFAULT_CAMERA: Camera = { position: [0, 0, 1000], up: [0, 1, 0] };

/** Points closer to the camera's plane than this, in steps, are behind it and not drawn. */
const NEAR = 1;

/** Projects points of the scene to drawing coordinates. */
export class Projection {
  private readonly position: Vector;
  private readonly look: Vector;
  private readonly across: Vector;
  private readonly upward: Vector;
  private readonly screen: number;

  constructor(camera: Camera = DEFAULT_CAMERA) {
    this.position = camera.position;
    this.look = normalise(scale(camera.position, -1));
    this.across = normalise(cross(this.look, camera.up));
    this.upward = cross(this.across, this.look);
    this.screen = Math.hypot(...camera.position) / 2;
  }

  /** How far in front of the camera a point is, along its line of sight. */
  depth(point: Vector): number {
    return dot(add(point, scale(this.position, -1)), this.look);
  }

  /** Drawing coordinates of a point, or undefined if it is behind the camera. */
  project(point: Vector): [number, number] | undefined {
    const offset = add(point, scale(this.position, -1));
    const depth = dot(offset, this.look);
    // A point cut at the near plane may land a hair inside it by rounding.
    if (depth < NEAR - 1e-9) return undefined;
    return [(this.screen * dot(offset, this.across)) / depth, (this.screen * dot(offset, this.upward)) / depth];
  }

  /** The part of a segment in front of the camera, projected, or undefined if none of it is. */
  segment(from: Vector, to: Vector): [[number, number], [number, number]] | undefined {
    const a = this.depth(from);
    const b = this.depth(to);
    if (a < NEAR && b < NEAR) return undefined;
    let start = from;
    let end = to;
    // Cut the segment where it crosses the near plane.
    if (a < NEAR) start = add(from, scale(add(to, scale(from, -1)), (NEAR - a) / (b - a)));
    else if (b < NEAR) end = add(from, scale(add(to, scale(from, -1)), (NEAR - a) / (b - a)));
    return [this.project(start)!, this.project(end)!];
  }
}

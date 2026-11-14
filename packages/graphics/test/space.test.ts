// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { type Frame, frameOf, orientationOf, pitchUp, plane, Projection, rollRight, START_FRAME, turnRight, type Vector } from '../src/space';

const close = (actual: Vector, expected: Vector): void => {
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 9));
};
const sameFrame = (actual: Frame, expected: Frame): void => {
  close(actual.forward, expected.forward);
  close(actual.right, expected.right);
  close(actual.up, expected.up);
};

describe('the turtle in 3D (5.1)', () => {
  it('turns, rolls and pitches about its own axes', () => {
    sameFrame(turnRight(START_FRAME, 90), { forward: [1, 0, 0], right: [0, -1, 0], up: [0, 0, 1] });
    sameFrame(rollRight(START_FRAME, 90), { forward: [0, 1, 0], right: [0, 0, -1], up: [1, 0, 0] });
    sameFrame(pitchUp(START_FRAME, 90), { forward: [0, 0, 1], right: [1, 0, 0], up: [0, -1, 0] });
  });

  it('takes leftroll 90 up 90 rightroll 90 to the same place as left 90, as section 5.1 says', () => {
    const rolled = rollRight(pitchUp(rollRight(START_FRAME, -90), 90), 90);
    sameFrame(rolled, turnRight(START_FRAME, -90));
  });

  it('comes back to the start after full turns of any kind, without drift', () => {
    let frame = START_FRAME;
    for (let i = 0; i < 3600; i++) frame = pitchUp(rollRight(turnRight(frame, 1), 1), 1);
    for (let i = 0; i < 3600; i++) frame = turnRight(rollRight(pitchUp(frame, -1), -1), -1);
    sameFrame(frame, START_FRAME);
    expect(Math.hypot(...frame.forward)).toBeCloseTo(1, 12);
  });

  it('reports [roll pitch heading] that rebuild the same frame (decision D2)', () => {
    for (const orientation of [
      [0, 0, 0],
      [0, 0, 90],
      [30, 0, 0],
      [0, 45, 0],
      [10, 20, 30],
      [350, 300, 200],
      [123, 80, 45],
    ] as const) {
      const reported = orientationOf(frameOf(orientation));
      sameFrame(frameOf(reported), frameOf(orientation));
      // Pitch from 0 to 90 or from 270 to 360; every angle from 0 up to 360.
      expect(reported[1] <= 90 || reported[1] >= 270).toBe(true);
      for (const value of reported) expect(value >= 0 && value < 360).toBe(true);
    }
    expect(orientationOf(frameOf([10, 20, 30]))).toEqual([10, 20, 30]);
    expect(orientationOf(turnRight(START_FRAME, 90))).toEqual([0, 0, 90]);
    expect(orientationOf(turnRight(START_FRAME, -90))).toEqual([0, 0, 270]);
  });

  it('gives roll 0 at pitch 90 or 270, where a roll only adds to the heading', () => {
    for (const pitch of [90, 270]) {
      const frame = frameOf([30, pitch, 40]);
      const reported = orientationOf(frame);
      expect(reported[0]).toBe(0);
      expect(reported[1]).toBe(pitch);
      sameFrame(frameOf(reported), frame);
    }
  });

  it('keeps 2D headings in the plane of the drawing until it rolls or pitches', () => {
    const { north, east } = plane([0, 0]);
    close(north, [0, 1, 0]);
    close(east, [1, 0, 0]);
  });
});

describe('the camera (5.2, decision D1)', () => {
  const camera = new Projection();

  it('looks straight on, with the screen halfway, so z = 0 shows at half size', () => {
    expect(camera.project([200, 0, 0])).toEqual([100, 0]);
    expect(camera.project([0, 100, 0])).toEqual([0, 50]);
    expect(camera.project([0, 0, 0])).toEqual([0, 0]);
  });

  it('shows nearer points larger and farther ones smaller', () => {
    expect(camera.project([200, 0, 500])![0]).toBeCloseTo(200, 9);
    expect(camera.project([200, 0, -1000])![0]).toBeCloseTo(50, 9);
  });

  it('draws only what is in front of the camera', () => {
    expect(camera.project([0, 0, 1000])).toBeUndefined();
    expect(camera.project([0, 0, 2000])).toBeUndefined();
    expect(camera.segment([0, 0, 1500], [0, 0, 1200])).toBeUndefined();
    const cut = camera.segment([100, 0, 0], [100, 0, 2000])!;
    expect(cut[0]).toEqual([50, 0]);
    // Cut one step in front of the camera, where the point is projected 500 times larger.
    expect(cut[1][0]).toBeCloseTo(50_000, 6);
  });
});

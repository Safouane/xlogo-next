// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { session } from './harness';

/**
 * The 3D commands of sections 5 and 6.7, run through the engine onto a real
 * drawing in memory. The camera is the provisional one of decision D1:
 * straight on, with z = 0 shown at half size.
 */

const in3d = () => session().run('perspective');

describe('perspective mode (4.2, 5.2)', () => {
  it('moves in space, and window, wrap or fence leave it', () => {
    const engine = in3d();
    engine.run('fd 100 up 90 fd 50');
    expect(engine.value('pos')).toBe('[ 0 100 50 ]');
    expect(engine.value('z')).toBe('50');
    engine.run('window');
    expect(engine.value('pos')).toBe('[ 0 100 ]');
    expect(engine.errorOf('print z')).toBe('error.only3d');
  });

  it('refuses the 3D commands outside perspective mode', () => {
    const engine = session();
    for (const program of ['rr 10', 'up 10', 'setxyz 1 2 3', 'setz 4', 'print roll', 'print orientation', 'polystart', 'textstart']) {
      expect(engine.errorOf(program), program).toBe('error.only3d');
    }
    expect(engine.errorOf('setpos [1 2 3]')).toBe('error.wrongType');
  });

  it('draws projected lines: z = 0 at half size, nearer points larger', () => {
    const engine = in3d();
    engine.run('setpc red fd 200');
    // The line ends 100 units up the drawing, half of 200.
    expect(engine.host.pixelAt(0, 90)).toEqual([255, 0, 0]);
    expect(engine.host.pixelAt(0, 110)).toEqual([255, 255, 255]);
    engine.run('pu home setz 500 pd setpc blue setxyz 100 0 500');
    // At z = 500 the screen is as close as the point, so x shows at full size.
    expect(engine.host.pixelAt(95, 0)).toEqual([0, 0, 255]);
  });

  it('reads and sets the orientation, as [roll pitch heading] (5.1, decision D2)', () => {
    const engine = in3d();
    engine.run('rr 10 up 20 rt 30');
    expect(engine.value('orientation')).toBe('[ 10 20 30 ]');
    expect(engine.value('(list roll pitch heading)')).toBe('[ 10 20 30 ]');
    engine.run('setorientation [0 0 0] lr 90 up 90 rr 90');
    expect(engine.value('orientation')).toBe('[ 0 0 270 ]');
    engine.run('setroll 45 setpitch 15 seth 100');
    expect(engine.value('orientation')).toBe('[ 45 15 100 ]');
  });

  it('measures towards and distance in space; [x y] points are at the turtle\'s height', () => {
    const engine = in3d();
    engine.run('setz 10');
    expect(engine.value('distance [3 4 10]')).toBe('5');
    expect(engine.value('distance [3 4]')).toBe('5');
    expect(engine.value('towards [100 0 77]')).toBe('90');
    engine.run('home');
    expect(engine.value('list pos orientation')).toBe('[ [ 0 0 0 ] [ 0 0 0 ] ]');
  });

  it('draws circles in the turtle\'s own plane, projected (decision D3)', () => {
    const engine = in3d().run('setpc red circle 100');
    // At z = 0 the circle of radius 100 shows with radius 50.
    expect(engine.host.pixelAt(50, 0)).toEqual([255, 0, 0]);
    expect(engine.host.pixelAt(0, -50)).toEqual([255, 0, 0]);
    expect(engine.host.pixelAt(100, 0)).toEqual([255, 255, 255]);
    // Pitched up 90, the turtle's plane is level (x and z), seen edge-on: a horizontal stroke through the centre.
    engine.run('cs setpc blue up 90 circle 100');
    expect(engine.host.pixelAt(30, 0)).toEqual([0, 0, 255]);
    expect(engine.host.pixelAt(0, 30)).toEqual([255, 255, 255]);
  });

  it('shows the turtle where it projects, and hides it behind the camera', () => {
    const engine = in3d().run('pu setxyz 200 0 0');
    expect(engine.host.activeTurtleView()).toMatchObject({ x: 100, y: 0, visible: true });
    engine.run('setz 1500');
    expect(engine.host.activeTurtleView().visible).toBe(false);
    // A line from behind the camera is drawn only where it is in front.
    engine.run('pd setpc red setxyz 0 0 0');
    expect(engine.host.pixelAt(0, 0)).toEqual([255, 0, 0]);
  });

  it('enters with each turtle in the plane of the drawing, facing as it did', () => {
    const engine = session().run('rt 30 fd 10 perspective');
    expect(engine.value('orientation')).toBe('[ 0 0 30 ]');
    expect(engine.value('z')).toBe('0');
  });
});

describe('recording for the 3D viewer (5.3, decision D4)', () => {
  it('records polygons, lines, points and labels with the pen colour of each vertex', () => {
    const engine = in3d();
    engine.run('setpc red polystart repeat 4 [fd 100 rt 90] polyend');
    engine.run('setpc blue linestart fd 50 up 90 fd 50 lineend');
    engine.run('pointstart dot [1 2 3] pointend');
    engine.run('textstart label "hi textend label "not');
    engine.run('polyview');
    const scene = engine.host.shownScene!;
    expect(scene.shapes.map((shape) => [shape.kind, shape.vertices.length / 6])).toEqual([
      ['polygon', 5],
      ['line', 3],
      ['points', 2],
    ]);
    expect(scene.shapes[0]!.vertices.slice(0, 6)).toEqual([0, 0, 0, 255, 0, 0]);
    expect(scene.shapes[1]!.vertices.slice(-6)).toEqual([0, 50, 50, 0, 0, 255]);
    expect(scene.labels.map((label) => label.text)).toEqual(['hi']);
  });

  it('drops unfinished shapes, too-small ones, and everything on clearscreen or leaving perspective', () => {
    const engine = in3d();
    engine.run('polystart fd 10 polyend linestart lineend polystart fd 10 rt 90 fd 10');
    engine.run('polyview');
    expect(engine.host.shownScene!.shapes).toEqual([]);
    engine.run('polystart fd 10 rt 90 fd 10 polyend cs polyview');
    expect(engine.host.shownScene!.shapes).toEqual([]);
    engine.run('perspective polystart fd 10 rt 90 fd 10 polyend window polyview');
    expect(engine.host.shownScene!.shapes).toEqual([]);
  });

  it('opens the viewer with polyview in any mode', () => {
    const engine = session().run('polyview');
    expect(engine.host.shownScene).toEqual({ shapes: [], labels: [] });
  });
});

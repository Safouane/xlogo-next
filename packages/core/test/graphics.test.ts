// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { printed, session } from './harness';

/**
 * The 2D graphics commands of sections 6.1 to 6.5 and 6.13, run through the
 * engine onto a real drawing in memory. Expected values come from the
 * specification, not from captured data.
 */

const value = (expression: string): string => session().value(expression);

describe('motion (6.1)', () => {
  it('moves and turns, and reports position and heading', () => {
    const engine = session();
    engine.run('fd 100 rt 90 fd 50 lt 45 bk 0');
    expect(engine.value('pos')).toBe('[ 50 100 ]');
    expect(engine.value('heading')).toBe('45');
    expect(engine.value('list x y')).toBe('[ 50 100 ]');
  });

  it('sets the position and heading directly', () => {
    const engine = session();
    engine.run('setpos [10 20] setx 30 sety -40 seth 400');
    expect(engine.value('pos')).toBe('[ 30 -40 ]');
    expect(engine.value('heading')).toBe('40');
    engine.run('setxy 5 6 home');
    expect(engine.value('list pos heading')).toBe('[ [ 0 0 ] 0 ]');
  });

  it('draws as it moves, in the pen colour', () => {
    const engine = session();
    engine.run('setpc red fd 50');
    expect(engine.host.pixelAt(0, 25)).toEqual([255, 0, 0]);
    engine.run('pu fd 50 pd');
    expect(engine.host.pixelAt(0, 75)).toEqual([255, 255, 255]);
  });

  it('measures towards and distance', () => {
    expect(value('towards [100 0]')).toBe('90');
    expect(value('distance [30 40]')).toBe('50');
  });

  it('draws circles and arcs around the turtle, which stays put', () => {
    const engine = session();
    engine.run('circle 100 arc 50 0 90');
    expect(engine.host.pixelAt(0, 100)).toEqual([0, 0, 0]);
    expect(engine.host.pixelAt(-100, 0)).toEqual([0, 0, 0]);
    expect(engine.value('pos')).toBe('[ 0 0 ]');
  });

  it('marks dots and draws labels in the pen colour', () => {
    const engine = session();
    engine.run('dot [20 30] label "hello');
    expect(engine.host.pixelAt(20, 30)).toEqual([0, 0, 0]);
    expect(engine.host.pixelAt(2, 2)).toEqual([0, 0, 0]);
  });

  it('checks list inputs', () => {
    expect(session().errorOf('setpos [1]')).toBe('error.wrongType');
    expect(session().errorOf('setpos [1 2 3]')).toBe('error.wrongType');
    expect(session().errorOf('setpos "a')).toBe('error.wrongType');
  });
});

describe('pen and screen (6.2)', () => {
  it('accepts the three colour forms of 4.4', () => {
    const engine = session();
    engine.run('setpc [10 20 30]');
    expect(engine.value('pc')).toBe('[ 10 20 30 ]');
    engine.run('setpc 13');
    expect(engine.value('pencolor')).toBe('[ 255 200 0 ]');
    engine.run('setpc purple');
    expect(engine.value('pc')).toBe('[ 128 0 255 ]');
    expect(engine.errorOf('setpc 17')).toBe('error.wrongType');
    expect(engine.errorOf('setpc [256 0 0]')).toBe('error.wrongType');
    expect(engine.errorOf('setpc "red')).toBe('error.wrongType');
  });

  it('lists the 17 named colours', () => {
    expect(value('(list black white gray lightgray brown pink)')).toBe(
      '[ [ 0 0 0 ] [ 255 255 255 ] [ 128 128 128 ] [ 192 192 192 ] [ 153 102 0 ] [ 255 175 175 ] ]',
    );
  });

  it('reports pen and turtle state', () => {
    const engine = session();
    expect(engine.value('(list pendown? visible? pw ps dq shape)')).toBe('[ true true 1 0 0 0 ]');
    engine.run('pu ht setpw 3 setps 1 setdq 1 setshape 4');
    expect(engine.value('(list pendown? visible? pw ps dq shape)')).toBe('[ false false 3 1 1 4 ]');
    expect(engine.errorOf('setshape 7')).toBe('error.wrongType');
    expect(engine.errorOf('setps 2')).toBe('error.wrongType');
    expect(engine.errorOf('setdq 3')).toBe('error.wrongType');
  });

  it('lowers the pen when choosing a pen mode', () => {
    const engine = session();
    engine.run('pu pe');
    expect(engine.value('pendown?')).toBe('true');
    engine.run('fd 50 ppt');
    expect(engine.host.pixelAt(0, 25)).toEqual([255, 255, 255]);
  });

  it('erases and reverses', () => {
    const engine = session();
    engine.run('fd 50 bk 50 pe fd 50');
    expect(engine.host.pixelAt(0, 25)).toEqual([255, 255, 255]);
    engine.run('home setpc blue px fd 50');
    expect(engine.host.pixelAt(0, 25)).toEqual([0, 0, 255]);
  });

  it('reads pixels with findcolor and sets the screen colour', () => {
    const engine = session();
    engine.run('setpc green fd 50 setsc yellow');
    expect(engine.value('fc [0 25]')).toBe('[ 0 255 0 ]');
    expect(engine.value('fc [100 100]')).toBe('[ 255 255 0 ]');
    expect(engine.value('sc')).toBe('[ 255 255 0 ]');
    expect(engine.errorOf('print fc [900 0]')).toBe('error.wrongType');
  });

  it('clears with clearscreen and wash', () => {
    const engine = session();
    engine.run('fd 50 rt 30 wash');
    expect(engine.host.pixelAt(0, 25)).toEqual([255, 255, 255]);
    expect(engine.value('list pos heading')).toBe('[ [ 0 50 ] 30 ]');
    engine.run('cs');
    expect(engine.value('list pos heading')).toBe('[ [ 0 0 ] 0 ]');
  });

  it('fills regions and polygons', () => {
    const engine = session();
    engine.run('repeat 4 [fd 100 rt 90] pu setpos [50 50] pd setpc red fill');
    expect(engine.host.pixelAt(50, 50)).toEqual([255, 0, 0]);
    expect(engine.host.pixelAt(150, 50)).toEqual([255, 255, 255]);
    engine.run('cs setpc blue fillpolygon [fd 100 rt 90 fd 100]');
    expect(engine.host.pixelAt(60, 70)).toEqual([0, 0, 255]);
    expect(engine.host.pixelAt(80, 20)).toEqual([255, 255, 255]);
    expect(engine.errorOf('fillpolygon [fd 10 1]')).toBe('error.unusedValue');
  });

  it('restores the defaults with resetall, including trace', () => {
    const engine = session();
    engine.run('setpc red setsc black setpw 5 trace setturtle 3 resetall');
    expect(engine.value('(list pc sc pw turtles)')).toBe('[ [ 0 0 0 ] [ 255 255 255 ] 1 [ 0 ] ]');
    expect(engine.vm.tracing).toBe(false);
  });
});

describe('drawing area (6.3)', () => {
  it('reports fence errors with the steps remaining', () => {
    const engine = session();
    engine.run('fence fd 400');
    try {
      engine.run('fd 200');
      expect.unreachable();
    } catch (error) {
      expect((error as { key: string }).key).toBe('error.fence');
      expect((error as { detail: string }).detail).toBe('100');
    }
  });

  it('wraps and windows', () => {
    const engine = session();
    engine.run('wrap fd 600');
    expect(engine.value('pos')).toBe('[ 0 -400 ]');
    engine.run('window fd 2000');
    expect(engine.value('pos')).toBe('[ 0 1600 ]');
  });

  it('sets the screen size and reports the zone', () => {
    const engine = session();
    engine.run('setscreensize [400 300]');
    expect(engine.value('screensize')).toBe('[ 400 300 ]');
    expect(engine.value('zonesize')).toBe('[ -200 150 200 -150 ]');
    expect(engine.errorOf('setscreensize [100000 100000]')).toBe('error.screenTooLarge');
    expect(engine.errorOf('setscreensize [0 10]')).toBe('error.wrongType');
  });

  it('keeps grid, axes and zoom settings', () => {
    const engine = session();
    engine.run('grid 20 30 setgridcolor red xaxis 50 setaxiscolor blue setzoom 2');
    expect(engine.value('(list grid? gridcolor xaxis? yaxis? axiscolor zoom)')).toBe('[ true [ 255 0 0 ] true false [ 0 0 255 ] 2 ]');
    engine.run('stopgrid axis 10');
    expect(engine.value('(list grid? xaxis? yaxis?)')).toBe('[ false true true ]');
    engine.run('stopaxis');
    expect(engine.value('(list xaxis? yaxis?)')).toBe('[ false false ]');
  });

  it('holds frames back in animation mode until refresh', () => {
    const engine = session();
    engine.host.publishIfLive();
    const before = engine.host.memory.presented.length;
    engine.run('animation fd 10');
    engine.host.publishIfLive();
    expect(engine.host.memory.presented).toHaveLength(before);
    engine.run('refresh stopanimation');
    expect(engine.host.memory.presented.length).toBeGreaterThan(before);
  });
});

describe('text on the drawing (6.4)', () => {
  it('sets and reports font settings', () => {
    const engine = session();
    expect(engine.value('fontname')).toBe('[ 1 [ Segoe UI ] ]');
    engine.run('setfontsize 20 setfn 2 setfontjustify [1 2]');
    expect(engine.value('(list fontsize fontname fontjustify)')).toBe('[ 20 [ 2 [ Times New Roman ] ] [ 1 2 ] ]');
    expect(engine.value('labellength "abcde')).toBe('60');
    expect(engine.errorOf('setfn 9')).toBe('error.wrongType');
    expect(engine.errorOf('setfontjustify [3 0]')).toBe('error.wrongType');
  });
});

describe('multiple turtles (6.13)', () => {
  it('creates, switches and erases turtles', () => {
    const engine = session();
    engine.run('fd 10 setturtle 2');
    expect(engine.value('(list turtle turtles pos visible?)')).toBe('[ 2 [ 0 2 ] [ 0 0 ] false ]');
    engine.run('setturtle 0');
    expect(engine.value('pos')).toBe('[ 0 10 ]');
    engine.run('ert 2');
    expect(engine.value('turtles')).toBe('[ 0 ]');
    expect(engine.errorOf('setturtle 16')).toBe('error.wrongType');
    engine.run('settm 20 setturtle 19');
    expect(engine.value('(list turtle tm)')).toBe('[ 19 20 ]');
  });
});

describe('the engine in another language', () => {
  it('runs graphics commands by their French names', () => {
    expect(printed('av 10 td 90 ec cap', 'fr')).toEqual(['90']);
  });
});

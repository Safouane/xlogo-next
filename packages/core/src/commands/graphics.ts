// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import type { GraphicsHost, Point3, Rgb } from '../host';
import { formatForPrint, isNumeric, LogoList, toNumber, type Value, wrongType } from '../values';
import type { Vm } from '../vm';
import { integerInput, listInput, numberInput } from './args';
import { removeAllControls } from './controls';

/**
 * Graphics: motion (6.1), pen and turtle appearance (6.2), the drawing area
 * (6.3), text on the drawing (6.4), colour names (6.5), 3D (6.7) and multiple
 * turtles (6.13). The commands check and convert inputs; the drawing itself
 * is the host's.
 */

/** The 17 colours of section 4.4, in index order. */
const COLORS: readonly (readonly [string, Rgb])[] = [
  ['black', [0, 0, 0]],
  ['red', [255, 0, 0]],
  ['green', [0, 255, 0]],
  ['yellow', [255, 255, 0]],
  ['blue', [0, 0, 255]],
  ['magenta', [255, 0, 255]],
  ['cyan', [0, 255, 255]],
  ['white', [255, 255, 255]],
  ['gray', [128, 128, 128]],
  ['lightgray', [192, 192, 192]],
  ['darkred', [128, 0, 0]],
  ['darkgreen', [0, 128, 0]],
  ['darkblue', [0, 0, 128]],
  ['orange', [255, 200, 0]],
  ['pink', [255, 175, 175]],
  ['purple', [128, 0, 255]],
  ['brown', [153, 102, 0]],
];

const rgbList = (rgb: Rgb): LogoList => new LogoList([...rgb]);

/** A colour input: `[r g b]` from 0 to 255, or an index from 0 to 16 (section 4.4). */
export function colorInput(args: readonly Value[], index: number, name: string): Rgb {
  const value = args[index]!;
  if (value instanceof LogoList) {
    if (value.items.length !== 3 || !value.items.every(isNumeric)) throw wrongType(name, value);
    const [r, g, b] = value.items.map((item) => Math.round(toNumber(item, name)));
    if (![r, g, b].every((channel) => channel! >= 0 && channel! <= 255)) throw wrongType(name, value);
    return [r!, g!, b!];
  }
  const colorIndex = toNumber(value, name);
  const found = Number.isInteger(colorIndex) ? COLORS[colorIndex] : undefined;
  if (!found) throw wrongType(name, value);
  return found[1];
}

/** A list of exactly `count` numbers, such as `[x y]`. */
function numbersInput(args: readonly Value[], index: number, count: number, name: string): number[] {
  const list = listInput(args, index, name);
  if (list.items.length !== count) throw wrongType(name, list);
  return list.items.map((item) => toNumber(item, name));
}

/**
 * A point: `[x y]`, or in perspective mode `[x y z]` (5.2). In perspective
 * mode a point given as `[x y]` is at the turtle's own z.
 */
function pointInput(vm: Vm, args: readonly Value[], index: number, name: string): Point3 {
  const list = listInput(args, index, name);
  const perspective = vm.host.isPerspective();
  if (list.items.length !== 2 && !(perspective && list.items.length === 3)) throw wrongType(name, list);
  const [x, y, z] = list.items.map((item) => toNumber(item, name));
  return [x!, y!, z ?? (perspective ? vm.host.position3()[2] : 0)];
}

/** The 3D commands work only in perspective mode (6.7). */
function only3d(vm: Vm, name: string): void {
  if (!vm.host.isPerspective()) throw new LogoError('error.only3d', name);
}

/** A 3D command that first checks for perspective mode. */
const command3d = (key: string, arity: number, run: (vm: Vm, args: readonly Value[], name: string) => void): Command =>
  command('3d', key, arity, (vm, a, n) => {
    only3d(vm, n);
    run(vm, a, n);
  });

const reporter3d = (key: string, run: (vm: Vm) => Value): Command =>
  reporter('3d', key, 0, (vm, _a, n) => {
    only3d(vm, n);
    return run(vm);
  });

/** A whole number from a fixed set of choices. */
function choiceInput(args: readonly Value[], index: number, choices: number, name: string): number {
  const value = numberInput(args, index, name);
  if (!Number.isInteger(value) || value < 0 || value >= choices) throw wrongType(name, args[index]!);
  return value;
}

function positiveInput(args: readonly Value[], index: number, name: string): number {
  const value = numberInput(args, index, name);
  if (!(value > 0)) throw wrongType(name, args[index]!);
  return value;
}

const graphics = (vm: Vm): GraphicsHost => vm.host;

export const graphicsCommands: readonly Command[] = [
  // Motion (6.1)
  command('turtle', 'forward', 1, (vm, a, n) => vm.host.forward(numberInput(a, 0, n))),
  command('turtle', 'back', 1, (vm, a, n) => vm.host.forward(-numberInput(a, 0, n))),
  command('turtle', 'right', 1, (vm, a, n) => vm.host.right(numberInput(a, 0, n))),
  command('turtle', 'left', 1, (vm, a, n) => vm.host.right(-numberInput(a, 0, n))),
  command('turtle', 'circle', 1, (vm, a, n) => graphics(vm).circle(numberInput(a, 0, n))),
  command('turtle', 'arc', 3, (vm, a, n) => graphics(vm).arc(numberInput(a, 0, n), numberInput(a, 1, n), numberInput(a, 2, n))),
  command('turtle', 'home', 0, (vm) => vm.host.home()),
  command('turtle', 'setposition', 1, (vm, a, n) => {
    const [x, y, z] = pointInput(vm, a, 0, n);
    if (vm.host.isPerspective()) vm.host.setPosition3(x, y, z);
    else vm.host.setPosition(x, y);
  }),
  command('turtle', 'setx', 1, (vm, a, n) => vm.host.setPosition(numberInput(a, 0, n), vm.host.position()[1])),
  command('turtle', 'sety', 1, (vm, a, n) => vm.host.setPosition(vm.host.position()[0], numberInput(a, 0, n))),
  command('turtle', 'setxy', 2, (vm, a, n) => vm.host.setPosition(numberInput(a, 0, n), numberInput(a, 1, n))),
  command('turtle', 'setheading', 1, (vm, a, n) => vm.host.setHeading(numberInput(a, 0, n))),
  command('turtle', 'label', 1, (vm, a) => vm.host.label(formatForPrint(a[0]!))),
  command('turtle', 'dot', 1, (vm, a, n) => {
    const [x, y, z] = pointInput(vm, a, 0, n);
    if (vm.host.isPerspective()) vm.host.dot3(x, y, z);
    else vm.host.dot(x, y);
  }),
  reporter('turtle', 'position', 0, (vm) => new LogoList([...(vm.host.isPerspective() ? vm.host.position3() : vm.host.position())])),
  reporter('turtle', 'z', 0, (vm, _a, n) => {
    only3d(vm, n);
    return vm.host.position3()[2];
  }),
  reporter('turtle', 'x', 0, (vm) => vm.host.position()[0]),
  reporter('turtle', 'y', 0, (vm) => vm.host.position()[1]),
  reporter('turtle', 'heading', 0, (vm) => vm.host.heading()),
  reporter('turtle', 'towards', 1, (vm, a, n) => {
    const [x, y, z] = pointInput(vm, a, 0, n);
    return vm.host.isPerspective() ? vm.host.towards3(x, y, z) : vm.host.towards(x, y);
  }),
  reporter('turtle', 'distance', 1, (vm, a, n) => {
    const [x, y, z] = pointInput(vm, a, 0, n);
    return vm.host.isPerspective() ? vm.host.distance3(x, y, z) : vm.host.distance(x, y);
  }),

  // Pen, screen and turtle appearance (6.2)
  command('drawing', 'showturtle', 0, (vm) => vm.host.setTurtleVisible(true)),
  command('drawing', 'hideturtle', 0, (vm) => vm.host.setTurtleVisible(false)),
  reporter('drawing', 'visible?', 0, (vm) => vm.bool(vm.host.isTurtleVisible())),
  command('drawing', 'clearscreen', 0, (vm) => vm.host.clearScreen()),
  command('drawing', 'wash', 0, (vm) => vm.host.wash()),
  command('drawing', 'resetall', 0, (vm) => {
    vm.host.resetAll();
    removeAllControls(vm);
    vm.tracing = false;
  }),
  command('drawing', 'pendown', 0, (vm) => vm.host.setPenDown(true)),
  command('drawing', 'penup', 0, (vm) => vm.host.setPenDown(false)),
  reporter('drawing', 'pendown?', 0, (vm) => vm.bool(vm.host.isPenDown())),
  command('drawing', 'penerase', 0, (vm) => vm.host.setPenMode('erase')),
  command('drawing', 'penreverse', 0, (vm) => vm.host.setPenMode('reverse')),
  command('drawing', 'penpaint', 0, (vm) => vm.host.setPenMode('paint')),
  command('drawing', 'setpencolor', 1, (vm, a, n) => vm.host.setPenColor(colorInput(a, 0, n))),
  reporter('drawing', 'pencolor', 0, (vm) => rgbList(vm.host.penColor())),
  command('drawing', 'setscreencolor', 1, (vm, a, n) => vm.host.setScreenColor(colorInput(a, 0, n))),
  reporter('drawing', 'screencolor', 0, (vm) => rgbList(vm.host.screenColor())),
  reporter('drawing', 'findcolor', 1, (vm, a, n) => {
    const [x, y] = numbersInput(a, 0, 2, n);
    return rgbList(vm.host.findColor(x!, y!));
  }),
  command('drawing', 'setpenwidth', 1, (vm, a, n) => {
    const width = numberInput(a, 0, n);
    if (width < 0) throw wrongType(n, a[0]!);
    vm.host.setPenWidth(width);
  }),
  reporter('drawing', 'penwidth', 0, (vm) => vm.host.penWidth()),
  command('drawing', 'setpenshape', 1, (vm, a, n) => vm.host.setPenShape(choiceInput(a, 0, 2, n))),
  reporter('drawing', 'penshape', 0, (vm) => vm.host.penShape()),
  command('drawing', 'setdrawingquality', 1, (vm, a, n) => vm.host.setQuality(choiceInput(a, 0, 3, n))),
  reporter('drawing', 'drawingquality', 0, (vm) => vm.host.getQuality()),
  command('drawing', 'setshape', 1, (vm, a, n) => vm.host.setShape(choiceInput(a, 0, 7, n))),
  reporter('drawing', 'shape', 0, (vm) => vm.host.shape()),
  command('drawing', 'fill', 0, (vm) => vm.host.fill()),
  command('drawing', 'fillzone', 0, (vm) => vm.host.fillZone()),
  command('drawing', 'fillpolygon', 1, (vm, a, n) => {
    const list = listInput(a, 0, n);
    vm.host.beginPolygon();
    vm.evaluate(list, (values) => {
      vm.host.endPolygon();
      if (values.length > 0) throw new LogoError('error.unusedValue', formatForPrint(values[values.length - 1]!));
    });
  }),

  // Drawing area (6.3)
  command('drawing', 'window', 0, (vm) => vm.host.setAreaMode('window')),
  command('drawing', 'wrap', 0, (vm) => vm.host.setAreaMode('wrap')),
  command('drawing', 'fence', 0, (vm) => vm.host.setAreaMode('fence')),
  command('drawing', 'perspective', 0, (vm) => vm.host.setAreaMode('perspective')),
  command('drawing', 'setscreensize', 1, (vm, a, n) => {
    const [width, height] = numbersInput(a, 0, 2, n);
    if (!(width! >= 1 && height! >= 1)) throw wrongType(n, a[0]!);
    vm.host.setScreenSize(Math.round(width!), Math.round(height!));
  }),
  reporter('drawing', 'screensize', 0, (vm) => new LogoList([...vm.host.screenSize()])),
  reporter('drawing', 'zonesize', 0, (vm) => new LogoList(vm.host.zoneSize().map((value) => Math.round(value)))),
  command('drawing', 'setzoom', 1, (vm, a, n) => vm.host.setZoom(positiveInput(a, 0, n))),
  reporter('drawing', 'zoom', 0, (vm) => vm.host.zoom()),
  command('drawing', 'grid', 2, (vm, a, n) => vm.host.setGrid(positiveInput(a, 0, n), positiveInput(a, 1, n))),
  command('drawing', 'stopgrid', 0, (vm) => vm.host.stopGrid()),
  command('drawing', 'setgridcolor', 1, (vm, a, n) => vm.host.setGridColor(colorInput(a, 0, n))),
  reporter('drawing', 'gridcolor', 0, (vm) => rgbList(vm.host.gridColor())),
  reporter('drawing', 'grid?', 0, (vm) => vm.bool(vm.host.isGridShown())),
  command('drawing', 'axis', 1, (vm, a, n) => vm.host.setAxis(positiveInput(a, 0, n), 'both')),
  command('drawing', 'xaxis', 1, (vm, a, n) => vm.host.setAxis(positiveInput(a, 0, n), 'x')),
  command('drawing', 'yaxis', 1, (vm, a, n) => vm.host.setAxis(positiveInput(a, 0, n), 'y')),
  command('drawing', 'stopaxis', 0, (vm) => vm.host.stopAxis()),
  command('drawing', 'setaxiscolor', 1, (vm, a, n) => vm.host.setAxisColor(colorInput(a, 0, n))),
  reporter('drawing', 'axiscolor', 0, (vm) => rgbList(vm.host.axisColor())),
  reporter('drawing', 'xaxis?', 0, (vm) => vm.bool(vm.host.isXAxisShown())),
  reporter('drawing', 'yaxis?', 0, (vm) => vm.bool(vm.host.isYAxisShown())),
  command('drawing', 'animation', 0, (vm) => vm.host.setAnimation(true)),
  command('drawing', 'stopanimation', 0, (vm) => vm.host.setAnimation(false)),
  command('drawing', 'refresh', 0, (vm) => vm.host.repaint()),

  // Text on the drawing (6.4)
  command('drawing', 'setfontsize', 1, (vm, a, n) => vm.host.setFontSize(positiveInput(a, 0, n))),
  reporter('drawing', 'fontsize', 0, (vm) => vm.host.fontSize()),
  command('drawing', 'setfontname', 1, (vm, a, n) => vm.host.setFontName(integerInput(a, 0, n))),
  reporter('drawing', 'fontname', 0, (vm) => {
    const [index, name] = vm.host.fontName();
    return new LogoList([index, new LogoList(name.split(' '))]);
  }),
  command('drawing', 'setfontjustify', 1, (vm, a, n) => {
    const [horizontal, vertical] = numbersInput(a, 0, 2, n);
    if (![horizontal, vertical].every((value) => value === 0 || value === 1 || value === 2)) throw wrongType(n, a[0]!);
    vm.host.setFontJustify(horizontal!, vertical!);
  }),
  reporter('drawing', 'fontjustify', 0, (vm) => new LogoList([...vm.host.fontJustify()])),
  reporter('drawing', 'labellength', 1, (vm, a) => vm.host.labelLength(formatForPrint(a[0]!))),

  // 3D (6.7): every command but polyview works only in perspective mode.
  command3d('rightroll', 1, (vm, a, n) => vm.host.rollRight(numberInput(a, 0, n))),
  command3d('leftroll', 1, (vm, a, n) => vm.host.rollRight(-numberInput(a, 0, n))),
  command3d('uppitch', 1, (vm, a, n) => vm.host.pitchUp(numberInput(a, 0, n))),
  command3d('downpitch', 1, (vm, a, n) => vm.host.pitchUp(-numberInput(a, 0, n))),
  command3d('setxyz', 3, (vm, a, n) => vm.host.setPosition3(numberInput(a, 0, n), numberInput(a, 1, n), numberInput(a, 2, n))),
  command3d('setz', 1, (vm, a, n) => {
    const [x, y] = vm.host.position3();
    vm.host.setPosition3(x, y, numberInput(a, 0, n));
  }),
  command3d('setorientation', 1, (vm, a, n) => {
    const [roll, pitch, heading] = numbersInput(a, 0, 3, n);
    vm.host.setOrientation([roll!, pitch!, heading!]);
  }),
  reporter3d('orientation', (vm) => new LogoList([...vm.host.orientation()])),
  command3d('setroll', 1, (vm, a, n) => {
    const [, pitch, heading] = vm.host.orientation();
    vm.host.setOrientation([numberInput(a, 0, n), pitch, heading]);
  }),
  reporter3d('roll', (vm) => vm.host.orientation()[0]),
  command3d('setpitch', 1, (vm, a, n) => {
    const [roll, , heading] = vm.host.orientation();
    vm.host.setOrientation([roll, numberInput(a, 0, n), heading]);
  }),
  reporter3d('pitch', (vm) => vm.host.orientation()[1]),
  command3d('polystart', 0, (vm) => vm.host.startShape('polygon')),
  command3d('polyend', 0, (vm) => vm.host.endShape('polygon')),
  command3d('linestart', 0, (vm) => vm.host.startShape('line')),
  command3d('lineend', 0, (vm) => vm.host.endShape('line')),
  command3d('pointstart', 0, (vm) => vm.host.startShape('points')),
  command3d('pointend', 0, (vm) => vm.host.endShape('points')),
  command3d('textstart', 0, (vm) => vm.host.setTextRecording(true)),
  command3d('textend', 0, (vm) => vm.host.setTextRecording(false)),
  command('3d', 'polyview', 0, (vm) => vm.host.showScene(vm.host.scene())),

  // Colour names (6.5)
  ...COLORS.map(([name, rgb]) => reporter('color', name, 0, () => rgbList(rgb))),

  // Multiple turtles (6.13)
  command('drawing', 'setturtle', 1, (vm, a, n) => {
    const id = numberInput(a, 0, n);
    if (!Number.isInteger(id) || id < 0) throw wrongType(n, a[0]!);
    vm.host.setTurtle(id);
  }),
  reporter('drawing', 'turtle', 0, (vm) => vm.host.activeTurtle()),
  reporter('drawing', 'turtles', 0, (vm) => new LogoList(vm.host.turtleNumbers())),
  command('drawing', 'eraseturtle', 1, (vm, a, n) => vm.host.eraseTurtle(integerInput(a, 0, n))),
  command('drawing', 'setturtlesmax', 1, (vm, a, n) => {
    const maximum = numberInput(a, 0, n);
    if (!Number.isInteger(maximum) || maximum < 1) throw wrongType(n, a[0]!);
    vm.host.setTurtlesMax(maximum);
  }),
  reporter('drawing', 'turtlesmax', 0, (vm) => vm.host.turtlesMax()),
];

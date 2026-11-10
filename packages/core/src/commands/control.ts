// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { compareNumbers, isNumeric, listSource, LogoList, type Value, wordText, wrongType } from '../values';
import type { Frame, Loop, Vm } from '../vm';
import { integerInput, listInput, numberInput, wordInput } from './args';
import { addExact } from './math';

/** Control, prefix `control` (section 6.11), and `wait`, prefix `time`. */

class RepeatLoop implements Loop {
  readonly countsRepeats = true;
  iteration = 1;

  constructor(
    private readonly body: LogoList,
    private readonly count: number,
  ) {}

  advance(vm: Vm, frame: Frame): boolean {
    if (this.iteration >= this.count) return false;
    this.iteration++;
    frame.ops = vm.codeFor(this.body, 'statements');
    frame.pc = 0;
    return true;
  }
}

class ForeverLoop implements Loop {
  readonly countsRepeats = true;
  iteration = 1;

  constructor(private readonly body: LogoList) {}

  advance(vm: Vm, frame: Frame): boolean {
    this.iteration++;
    frame.ops = vm.codeFor(this.body, 'statements');
    frame.pc = 0;
    return true;
  }
}

/** Sets a loop variable: local to the running procedure, otherwise global. */
function setLoopVariable(vm: Vm, name: string, value: Value): void {
  if (vm.inProcedure) vm.makeLocal(name, value);
  else vm.make(name, value);
}

class ForLoop implements Loop {
  readonly countsRepeats = false;
  iteration = 1;

  constructor(
    private readonly body: LogoList,
    private readonly variable: string,
    private current: Value,
    private readonly end: Value,
    private readonly step: Value,
  ) {}

  /** Whether the value has not passed the end. */
  inRange(): boolean {
    const order = compareNumbers(this.current, this.end, 'for');
    return compareNumbers(this.step, 0, 'for') > 0 ? order <= 0 : order >= 0;
  }

  begin(vm: Vm): void {
    setLoopVariable(vm, this.variable, this.current);
    vm.pushLoop(vm.codeFor(this.body, 'statements'), this);
  }

  advance(vm: Vm, frame: Frame): boolean {
    this.current = addExact(this.current, this.step, 'for');
    if (!this.inRange()) return false;
    this.iteration++;
    setLoopVariable(vm, this.variable, this.current);
    frame.ops = vm.codeFor(this.body, 'statements');
    frame.pc = 0;
    return true;
  }
}

class ForeachLoop implements Loop {
  readonly countsRepeats = false;
  iteration = 1;

  constructor(
    private readonly body: LogoList,
    private readonly variable: string,
    private readonly items: readonly Value[],
  ) {}

  begin(vm: Vm): void {
    setLoopVariable(vm, this.variable, this.items[0]!);
    vm.pushLoop(vm.codeFor(this.body, 'statements'), this);
  }

  advance(vm: Vm, frame: Frame): boolean {
    if (this.iteration >= this.items.length) return false;
    setLoopVariable(vm, this.variable, this.items[this.iteration++]!);
    frame.ops = vm.codeFor(this.body, 'statements');
    frame.pc = 0;
    return true;
  }
}

/**
 * `while`, `repeatwhile` and `repeatuntil`. The frame alternates between the
 * test, compiled to leave its value, and the body.
 */
class TestedLoop implements Loop {
  readonly countsRepeats = false;
  iteration = 1;
  private testing: boolean;

  constructor(
    private readonly name: string,
    private readonly test: LogoList,
    private readonly body: LogoList,
    /** The test result that keeps the loop going. */
    private readonly continueWhen: boolean,
    testFirst: boolean,
  ) {
    this.testing = testFirst;
  }

  firstOps(vm: Vm): ReturnType<Vm['codeFor']> {
    return this.testing ? vm.codeFor(this.test, 'values') : vm.codeFor(this.body, 'statements');
  }

  advance(vm: Vm, frame: Frame): boolean {
    if (this.testing) {
      const result = vm.truth(vm.takeTestValue(frame, this.name), this.name);
      if (result !== this.continueWhen) return false;
      this.testing = false;
      this.iteration++;
      frame.ops = vm.codeFor(this.body, 'statements');
    } else {
      this.testing = true;
      frame.ops = vm.codeFor(this.test, 'values');
    }
    frame.pc = 0;
    return true;
  }
}

function startTested(vm: Vm, a: readonly Value[], n: string, testFirst: boolean, continueWhen: boolean): void {
  const [test, body] = testFirst ? [listInput(a, 0, n), listInput(a, 1, n)] : [listInput(a, 1, n), listInput(a, 0, n)];
  const loop = new TestedLoop(n, test, body, continueWhen, testFirst);
  vm.pushLoop(loop.firstOps(vm), loop);
}

/** The tail of each `for` header, kept so that its compiled form is reused. */
const headerTails = new WeakMap<LogoList, LogoList>();

function runFor(vm: Vm, header: LogoList, body: LogoList, name: string): void {
  const variable = header.items[0];
  if (variable === undefined || variable instanceof LogoList || header.items.length < 3 || header.items.length > 4) {
    throw wrongType(name, header);
  }
  let tail = headerTails.get(header);
  if (!tail) {
    // Each element is its own expression, so `[i 3 1 -1]` has a step of -1.
    const source = header.items
      .slice(1)
      .map((item) => `(${listSource(new LogoList([item]))})`)
      .join(' ');
    tail = new LogoList(header.items.slice(1), source);
    headerTails.set(header, tail);
  }
  vm.evaluate(tail, (values) => {
    const [start, end, step = 1] = values;
    if (values.length < 2 || values.length > 3) throw wrongType(name, header);
    for (const value of values) if (!isNumeric(value)) throw wrongType(name, value);
    if (compareNumbers(step, 0, name) === 0) throw wrongType(name, step);
    const loop = new ForLoop(body, wordText(variable, name), start!, end!, step);
    if (loop.inRange()) loop.begin(vm);
  });
}

/** A word to run is treated as a one-word list. */
function runnable(value: Value, name: string): LogoList {
  if (value instanceof LogoList) return value;
  return new LogoList([wordText(value, name)]);
}

export const controlCommands: readonly Command[] = [
  command(
    'control',
    'if',
    2,
    (vm, a, n) => {
      const chosen = vm.truth(a[0]!, n) ? a[1] : a[2];
      if (chosen !== undefined) vm.runList(listInput([chosen], 0, n));
    },
    { optionalList: true },
  ),
  command('control', 'ifelse', 3, (vm, a, n) => vm.runList(listInput(a, vm.truth(a[0]!, n) ? 1 : 2, n))),
  command('control', 'repeat', 2, (vm, a, n) => {
    const count = integerInput(a, 0, n);
    const body = listInput(a, 1, n);
    if (count > 0) vm.pushLoop(vm.codeFor(body, 'statements'), new RepeatLoop(body, count));
  }),
  reporter('control', 'repcount', 0, (vm) => vm.repeatCount()),
  command('control', 'for', 2, (vm, a, n) => runFor(vm, listInput(a, 0, n), listInput(a, 1, n), n)),
  command('control', 'while', 2, (vm, a, n) => startTested(vm, a, n, true, true)),
  command('control', 'foreach', 3, (vm, a, n) => {
    const name = wordInput(a, 0, n);
    const source = a[1]!;
    const items = source instanceof LogoList ? source.items : wordText(source, n).split('');
    const body = listInput(a, 2, n);
    if (items.length > 0) new ForeachLoop(body, name, items).begin(vm);
  }),
  command('control', 'forever', 1, (vm, a, n) => {
    const body = listInput(a, 0, n);
    vm.pushLoop(vm.codeFor(body, 'statements'), new ForeverLoop(body));
  }),
  command('control', 'repeatwhile', 2, (vm, a, n) => startTested(vm, a, n, false, true)),
  command('control', 'repeatuntil', 2, (vm, a, n) => startTested(vm, a, n, false, false)),
  command('control', 'stop', 0, (vm) => vm.stop()),
  command('control', 'stopall', 0, (vm) => vm.stopAll()),
  command('control', 'output', 1, (vm, a) => vm.output(a[0]!)),
  command('control', 'run', 1, (vm, a, n) => vm.runList(runnable(a[0]!, n))),
  command('control', 'trace', 0, (vm) => {
    vm.tracing = true;
  }),
  command('control', 'stoptrace', 0, (vm) => {
    vm.tracing = false;
  }),
];

export const timeCommands: readonly Command[] = [
  command('time', 'wait', 1, (vm, a, n) => {
    const ticks = numberInput(a, 0, n);
    if (ticks < 0) throw wrongType(n, a[0]!);
    vm.host.sleep((ticks / 60) * 1000);
  }),
  command('time', 'countdown', 1, (vm, a, n) => {
    vm.countdownEnd = vm.host.uptime() + numberInput(a, 0, n) * 1000;
  }),
  reporter('time', 'endcountdown?', 0, (vm) => vm.bool(vm.host.uptime() >= vm.countdownEnd)),
  reporter('time', 'date', 0, (vm) => {
    const now = new Date(vm.host.now());
    return new LogoList([now.getDate(), now.getMonth() + 1, now.getFullYear()]);
  }),
  reporter('time', 'time', 0, (vm) => {
    const now = new Date(vm.host.now());
    return new LogoList([now.getHours(), now.getMinutes(), now.getSeconds()]);
  }),
  reporter('time', 'pasttime', 0, (vm) => Math.floor(vm.host.uptime() / 1000)),
];

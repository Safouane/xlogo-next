// SPDX-License-Identifier: Apache-2.0
import { LogoError } from './errors';
import { formatForPrint, LogoList, toNumber, type Value } from './values';
import type { Vm } from './vm';

export interface Command {
  /** Longest English name, as in the captured command tables. */
  readonly key: string;
  readonly arity: number;
  readonly outputs: boolean;
  run(vm: Vm, args: readonly Value[], name: string): Value | void;
}

function command(key: string, arity: number, run: Command['run'], outputs = false): Command {
  return { key, arity, outputs, run };
}

const number = (args: readonly Value[], index: number, name: string): number => toNumber(args[index]!, name);

function list(args: readonly Value[], index: number, name: string): LogoList {
  const value = args[index]!;
  if (value instanceof LogoList) return value;
  throw new LogoError('error.wrongType', `${name}: ${formatForPrint(value)}`);
}

/** The small command set that the first milestone's benchmark needs. */
export const milestoneCommands: readonly Command[] = [
  command('forward', 1, (vm, a, n) => vm.host.forward(number(a, 0, n))),
  command('back', 1, (vm, a, n) => vm.host.forward(-number(a, 0, n))),
  command('right', 1, (vm, a, n) => vm.host.right(number(a, 0, n))),
  command('left', 1, (vm, a, n) => vm.host.right(-number(a, 0, n))),
  command('home', 0, (vm) => vm.host.home()),
  command('clearscreen', 0, (vm) => vm.host.clearScreen()),
  command('wash', 0, (vm) => vm.host.wash()),
  command('penup', 0, (vm) => vm.host.setPenDown(false)),
  command('pendown', 0, (vm) => vm.host.setPenDown(true)),
  command('showturtle', 0, (vm) => vm.host.setTurtleVisible(true)),
  command('hideturtle', 0, (vm) => vm.host.setTurtleVisible(false)),
  command('setpencolor', 1, (vm, a, n) => {
    const colour = list(a, 0, n);
    const [r, g, b] = colour.items;
    if (colour.items.length !== 3 || r === undefined || g === undefined || b === undefined) {
      throw new LogoError('error.wrongType', `${n}: ${formatForPrint(colour)}`);
    }
    vm.host.setPenColor(toNumber(r, n), toNumber(g, n), toNumber(b, n));
  }),
  command('animation', 0, (vm) => vm.host.setAnimation(true)),
  command('stopanimation', 0, (vm) => vm.host.setAnimation(false)),
  command('refresh', 0, (vm) => vm.host.repaint()),
  command('print', 1, (vm, a) => vm.host.print(formatForPrint(a[0]!))),
  command('wait', 1, (vm, a, n) => vm.host.sleep((number(a, 0, n) / 60) * 1000)),
  command('repeat', 2, (vm, a, n) => vm.pushRepeat(list(a, 1, n), Math.trunc(number(a, 0, n)))),
  command('forever', 1, (vm, a, n) => vm.pushForever(list(a, 0, n))),
  command('repcount', 0, (vm) => vm.repeatCount(), true),
  command('globalmake', 2, (vm, a) => vm.setVariable(String(a[0]!), a[1]!)),
  command('sum', 2, (_vm, a, n) => number(a, 0, n) + number(a, 1, n), true),
  command('difference', 2, (_vm, a, n) => number(a, 0, n) - number(a, 1, n), true),
  command('product', 2, (_vm, a, n) => number(a, 0, n) * number(a, 1, n), true),
  command(
    'divide',
    2,
    (_vm, a, n) => {
      const divisor = number(a, 1, n);
      if (divisor === 0) throw new LogoError('error.divideByZero');
      return number(a, 0, n) / divisor;
    },
    true,
  ),
  command('minus', 1, (_vm, a, n) => -number(a, 0, n), true),
  command('random', 1, (vm, a, n) => vm.host.random(number(a, 0, n)), true),
];

export type NameTable = Readonly<Record<string, readonly string[]>>;

/** Resolves a language's command names to commands, without allocating on the fast path. */
export class CommandTable {
  private readonly names = new Map<string, Command>();
  private readonly keys = new Map<string, Command>();

  constructor(commands: readonly Command[], names: NameTable) {
    for (const entry of commands) {
      this.keys.set(entry.key, entry);
      const aliases = names[entry.key];
      if (!aliases) throw new Error(`Command "${entry.key}" is missing from the language table`);
      for (const alias of aliases) this.names.set(alias.toLowerCase(), entry);
    }
  }

  byName(name: string): Command | undefined {
    return this.names.get(name);
  }

  byKey(key: string): Command | undefined {
    return this.keys.get(key);
  }
}

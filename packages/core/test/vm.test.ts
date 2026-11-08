// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { commandTableFor } from '../../locales/src/index';
import { CommandTable, LogoError, milestoneCommands, Vm, type EngineHost, type ErrorKey } from '../src/index';

class RecordingHost implements EngineHost {
  readonly calls: string[] = [];
  readonly printed: string[] = [];
  forward(d: number): void {
    this.calls.push(`fd ${d}`);
  }
  right(d: number): void {
    this.calls.push(`rt ${d}`);
  }
  home(): void {}
  clearScreen(): void {}
  wash(): void {}
  setPenDown(): void {}
  setPenColor(): void {}
  setTurtleVisible(): void {}
  setAnimation(): void {}
  repaint(): void {}
  print(text: string): void {
    this.printed.push(text);
  }
  sleep(): void {}
  random(): number {
    return 0;
  }
}

function execute(source: string): RecordingHost {
  const host = new RecordingHost();
  const vm = new Vm(host, new CommandTable(milestoneCommands, commandTableFor('en')));
  vm.load(source);
  while (vm.runSlice(1000) === 'running');
  return host;
}

function errorKey(source: string): ErrorKey | undefined {
  try {
    execute(source);
    return undefined;
  } catch (error) {
    if (error instanceof LogoError) return error.key;
    throw error;
  }
}

describe('reader and evaluator', () => {
  it('runs prefix commands without needing spaces around delimiters', () => {
    expect(execute('repeat 2[fd 100 rt 90]').calls).toEqual(['fd 100', 'rt 90', 'fd 100', 'rt 90']);
  });

  it('accepts the aliases in the captured English table, in any case', () => {
    expect(execute('FD 5 Forward 6 bk 7').calls).toEqual(['fd 5', 'fd 6', 'fd -7']);
  });

  it('reads - after a value as subtraction, so a following value is left over', () => {
    expect(execute('fd 200 -10').calls).toEqual(['fd 190']);
    expect(errorKey('make "a -5')).toBe('error.missingInput');
  });

  it('reads - elsewhere as negation', () => {
    expect(execute('fd 2*-3').calls).toEqual(['fd -6']);
    expect(execute('fd (-5)').calls).toEqual(['fd -5']);
  });

  it('applies operator precedence', () => {
    expect(execute('print 2+3*4').printed).toEqual(['14']);
    expect(execute('print (2+3)*4').printed).toEqual(['20']);
  });

  it('nests repeat and counts iterations from 1', () => {
    expect(execute('repeat 2 [repeat 2 [print repcount] print repcount]').printed).toEqual(['1', '2', '1', '1', '2', '2']);
  });

  it('does not read a list until something runs it', () => {
    expect(execute('make "later [nosuchcommand 1] print 1').printed).toEqual(['1']);
    expect(errorKey('repeat 1 [nosuchcommand 1]')).toBe('error.unknownName');
  });

  it('prints a list without its outer brackets', () => {
    expect(execute('print [a [b c] 3]').printed).toEqual(['a [b c] 3']);
  });

  it('holds nested control flow in explicit frames, not on the JavaScript stack', () => {
    const nested = `${'repeat 1 ['.repeat(5000)}print 1${']'.repeat(5000)}`;
    expect(execute(nested).printed).toEqual(['1']);
  });

  it('can stop between slices and resume', () => {
    const host = new RecordingHost();
    const vm = new Vm(host, new CommandTable(milestoneCommands, commandTableFor('en')));
    vm.load('forever [fd 1]');
    expect(vm.runSlice(100)).toBe('running');
    const before = host.calls.length;
    expect(before).toBeGreaterThan(0);
    expect(vm.runSlice(100)).toBe('running');
    expect(host.calls.length).toBeGreaterThan(before);
  });

  it.each([
    ['nosuchcommand', 'error.unknownName'],
    ['1', 'error.unusedValue'],
    ['fd', 'error.missingInput'],
    ['fd [1]', 'error.wrongType'],
    ['print 1/0', 'error.divideByZero'],
    ['print :missing', 'error.undefinedVariable'],
  ] as const)('reports the condition for %s', (source, key) => {
    expect(errorKey(source)).toBe(key);
  });
});

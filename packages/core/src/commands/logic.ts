// SPDX-License-Identifier: Apache-2.0
import { type Command, reporter } from '../command';
import { equalValues, isNumeric, LogoList, toExact, type Value, wordText } from '../values';
import { wordInput } from './args';

/** Logic and tests, prefix `control` (section 6.9). */

function allTrue(vm: Parameters<Command['run']>[0], args: readonly Value[], name: string): boolean {
  let result = true;
  // Every input is checked, as every input has already been evaluated.
  for (const value of args) if (!vm.truth(value, name)) result = false;
  return result;
}

function memberOf(item: Value, container: Value, name: string): boolean {
  if (container instanceof LogoList) return container.items.some((element) => equalValues(item, element));
  if (item instanceof LogoList) return false;
  const letter = wordText(item, name);
  return letter.length === 1 && wordText(container, name).includes(letter);
}

export const logicCommands: readonly Command[] = [
  reporter('control', 'true', 0, (vm) => vm.bool(true)),
  reporter('control', 'false', 0, (vm) => vm.bool(false)),
  reporter('control', 'and', 2, (vm, a, n) => vm.bool(allTrue(vm, a, n)), { variadic: true }),
  reporter(
    'control',
    'or',
    2,
    (vm, a, n) => {
      let result = false;
      for (const value of a) if (vm.truth(value, n)) result = true;
      return vm.bool(result);
    },
    { variadic: true },
  ),
  reporter('control', 'not', 1, (vm, a, n) => vm.bool(!vm.truth(a[0]!, n))),
  reporter('control', 'word?', 1, (vm, a) => vm.bool(!(a[0] instanceof LogoList))),
  reporter('control', 'number?', 1, (vm, a) => vm.bool(isNumeric(a[0]!))),
  reporter('control', 'integer?', 1, (vm, a, n) => vm.bool(isNumeric(a[0]!) && toExact(a[0]!, n).isInteger())),
  reporter('control', 'list?', 1, (vm, a) => vm.bool(a[0] instanceof LogoList)),
  reporter('control', 'empty?', 1, (vm, a, n) => {
    const value = a[0]!;
    return vm.bool(value instanceof LogoList ? value.items.length === 0 : wordText(value, n) === '');
  }),
  reporter('control', 'equal?', 2, (vm, a) => vm.bool(equalValues(a[0]!, a[1]!))),
  reporter('control', 'before?', 2, (vm, a, n) => vm.bool(wordInput(a, 0, n) < wordInput(a, 1, n))),
  reporter('control', 'member?', 2, (vm, a, n) => vm.bool(memberOf(a[0]!, a[1]!, n))),
  reporter('control', 'primitive?', 1, (vm, a, n) => vm.bool(vm.commandTable.isPrimitive(wordInput(a, 0, n)))),
  reporter('control', 'procedure?', 1, (vm, a, n) =>
    vm.bool(vm.workspace.procedures.has(wordInput(a, 0, n).toLowerCase())),
  ),
  reporter('control', 'variable?', 1, (vm, a, n) => vm.bool(vm.hasVariable(wordInput(a, 0, n)))),
];

// SPDX-License-Identifier: Apache-2.0
import { type Command, reporter } from '../command';
import { equalValues, LogoList, type Value, wordText, wrongType } from '../values';
import type { Vm } from '../vm';
import { integerInput, listInput, positionInput, wordInput } from './args';

/**
 * Words and lists, prefix `list` (section 6.10). Commands that accept a word
 * or a list act on the letters of a word and the elements of a list.
 */

function makeList(vm: Vm, items: Value[], name: string): LogoList {
  vm.checkSize(items.length, name);
  return new LogoList(items);
}

function makeWord(vm: Vm, text: string, name: string): string {
  vm.checkSize(text.length, name);
  return text;
}

/** Elements of a list, or letters of a word, and a way to rebuild the same kind. */
function parts(value: Value, name: string): { items: readonly Value[]; isList: boolean } {
  if (value instanceof LogoList) return { items: value.items, isList: true };
  return { items: wordText(value, name).split(''), isList: false };
}

function rebuild(vm: Vm, items: Value[], isList: boolean, name: string): Value {
  return isList ? makeList(vm, items, name) : makeWord(vm, items.join(''), name);
}

function nonEmpty(value: Value, name: string): { items: readonly Value[]; isList: boolean } {
  const result = parts(value, name);
  if (result.items.length === 0) throw wrongType(name, value);
  return result;
}

export const listCommands: readonly Command[] = [
  reporter(
    'list',
    'word',
    2,
    (vm, a, n) => makeWord(vm, a.map((value) => wordText(value, n)).join(''), n),
    { variadic: true },
  ),
  reporter('list', 'list', 2, (vm, a, n) => makeList(vm, a.slice(), n), { variadic: true }),
  reporter(
    'list',
    'sentence',
    2,
    (vm, a, n) => makeList(vm, a.flatMap((value) => (value instanceof LogoList ? value.items : [value])), n),
    { variadic: true },
  ),
  reporter('list', 'fput', 2, (vm, a, n) => makeList(vm, [a[0]!, ...listInput(a, 1, n).items], n)),
  reporter('list', 'lput', 2, (vm, a, n) => makeList(vm, [...listInput(a, 1, n).items, a[0]!], n)),
  reporter('list', 'reverse', 1, (vm, a, n) => {
    const { items, isList } = parts(a[0]!, n);
    return rebuild(vm, items.slice().reverse(), isList, n);
  }),
  reporter('list', 'pick', 1, (vm, a, n) => {
    const { items } = nonEmpty(a[0]!, n);
    return items[Math.floor(vm.host.random() * items.length)]!;
  }),
  reporter('list', 'remove', 2, (vm, a, n) =>
    makeList(vm, listInput(a, 1, n).items.filter((item) => !equalValues(item, a[0]!)), n),
  ),
  reporter('list', 'item', 2, (_vm, a, n) => {
    const { items } = parts(a[1]!, n);
    return items[positionInput(a, 0, items.length, n) - 1]!;
  }),
  reporter('list', 'first', 1, (_vm, a, n) => nonEmpty(a[0]!, n).items[0]!),
  reporter('list', 'last', 1, (_vm, a, n) => {
    const { items } = nonEmpty(a[0]!, n);
    return items[items.length - 1]!;
  }),
  reporter('list', 'butfirst', 1, (vm, a, n) => {
    const { items, isList } = nonEmpty(a[0]!, n);
    return rebuild(vm, items.slice(1), isList, n);
  }),
  reporter('list', 'butlast', 1, (vm, a, n) => {
    const { items, isList } = nonEmpty(a[0]!, n);
    return rebuild(vm, items.slice(0, -1), isList, n);
  }),
  reporter('list', 'setitem', 3, (vm, a, n) => {
    const items = listInput(a, 0, n).items.slice();
    items[positionInput(a, 1, items.length, n) - 1] = a[2]!;
    return makeList(vm, items, n);
  }),
  reporter('list', 'additem', 3, (vm, a, n) => {
    const items = listInput(a, 0, n).items.slice();
    items.splice(positionInput(a, 1, items.length, n, true) - 1, 0, a[2]!);
    return makeList(vm, items, n);
  }),
  reporter('list', 'count', 1, (_vm, a, n) => parts(a[0]!, n).items.length),
  reporter('list', 'member', 2, (vm, a, n) => {
    const container = a[1]!;
    if (container instanceof LogoList) {
      const index = container.items.findIndex((item) => equalValues(item, a[0]!));
      return index < 0 ? vm.bool(false) : new LogoList(container.items.slice(index));
    }
    const text = wordText(container, n);
    const index = a[0] instanceof LogoList ? -1 : text.indexOf(wordText(a[0]!, n));
    return index < 0 ? vm.bool(false) : text.slice(index);
  }),
  reporter('list', 'unicode', 1, (_vm, a, n) => {
    const text = wordInput(a, 0, n);
    if (text.length === 0) throw wrongType(n, a[0]!);
    return text.codePointAt(0)!;
  }),
  reporter('list', 'character', 1, (_vm, a, n) => {
    const code = integerInput(a, 0, n);
    if (code < 0 || code > 0x10ffff) throw wrongType(n, a[0]!);
    return String.fromCodePoint(code);
  }),
];

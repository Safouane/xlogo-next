// SPDX-License-Identifier: Apache-2.0
import { LogoError } from '../errors';
import { LogoList, toNumber, type Value, wordText, wrongType } from '../values';

/** Input helpers. Each raises `error.wrongType` naming the command and the value. */

export const numberInput = (args: readonly Value[], index: number, name: string): number => toNumber(args[index]!, name);

export function integerInput(args: readonly Value[], index: number, name: string): number {
  return Math.trunc(toNumber(args[index]!, name));
}

export function listInput(args: readonly Value[], index: number, name: string): LogoList {
  const value = args[index]!;
  if (value instanceof LogoList) return value;
  throw wrongType(name, value);
}

export const wordInput = (args: readonly Value[], index: number, name: string): string => wordText(args[index]!, name);

/** A word, or a list of words, as `erasevariable` and `local` accept. */
export function namesInput(args: readonly Value[], index: number, name: string): string[] {
  const value = args[index]!;
  if (value instanceof LogoList) return value.items.map((item) => wordText(item, name));
  return [wordText(value, name)];
}

/** A 1-based position within `size` items, or a wrong-type error. */
export function positionInput(args: readonly Value[], index: number, size: number, name: string, allowEnd = false): number {
  const position = integerInput(args, index, name);
  if (position < 1 || position > size + (allowEnd ? 1 : 0)) throw wrongType(name, args[index]!);
  return position;
}

export function notAvailable(name: string): never {
  throw new LogoError('error.notAvailable', name);
}

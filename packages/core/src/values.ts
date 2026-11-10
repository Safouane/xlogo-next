// SPDX-License-Identifier: Apache-2.0
import type Decimal from 'decimal.js';
import type { CompiledCode } from './compiler';
import { LogoError } from './errors';
import { Exact, formatDouble, formatExact, isDecimal, isNumberText } from './number';

/**
 * The three value kinds of section 3.1. A number is also a word, so a number
 * may be held as a word (keeping its spelling), a double or an exact decimal.
 */
export type Value = string | number | Decimal | LogoList;

/** A list keeps its source text, and is compiled only when something runs it. */
export class LogoList {
  /** Compiled forms, valid while `generation` matches the workspace. */
  cache: CompiledCode | undefined;

  constructor(
    readonly items: readonly Value[],
    /** The text between the brackets, when the list was read from a program. */
    readonly source?: string,
  ) {}

  static readonly empty = new LogoList([]);
}

export const isList = (value: Value): value is LogoList => value instanceof LogoList;

/** The text of a word or number, or a wrong-type error naming the command. */
export function wordText(value: Value, commandName: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatDouble(value);
  if (value instanceof LogoList) throw wrongType(commandName, value);
  return formatExact(value);
}

export function wrongType(commandName: string, value: Value): LogoError {
  return new LogoError('error.wrongType', `${commandName}: ${formatValue(value)}`);
}

export function isNumeric(value: Value): boolean {
  if (typeof value === 'number') return true;
  if (typeof value === 'string') return isNumberText(value);
  return !(value instanceof LogoList);
}

export function toNumber(value: Value, commandName: string): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (isNumberText(value)) return Number(value);
  } else if (!(value instanceof LogoList)) {
    return value.toNumber();
  }
  throw wrongType(commandName, value);
}

export function toExact(value: Value, commandName: string): Decimal {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return new Exact(value);
  } else if (typeof value === 'string') {
    if (isNumberText(value)) return new Exact(value);
  } else if (!(value instanceof LogoList)) {
    return value;
  }
  throw wrongType(commandName, value);
}

/** A value as it appears inside a list or in an error message. */
export function formatValue(value: Value): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatDouble(value);
  if (value instanceof LogoList) {
    return value.items.length === 0 ? '[ ]' : `[ ${value.items.map(formatValue).join(' ')} ]`;
  }
  return formatExact(value);
}

/** The printed form of a top-level value: a list prints without its outer brackets. */
export function formatForPrint(value: Value): string {
  if (value instanceof LogoList) return value.items.map(formatValue).join(' ');
  return formatValue(value);
}

/**
 * Value equality for `equal?`, `=`, `member?` and `remove`. Two numbers
 * compare by value, so `1.50` equals `1.5`; other words compare exactly.
 */
export function equalValues(a: Value, b: Value): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (a instanceof LogoList || b instanceof LogoList) {
    if (!(a instanceof LogoList) || !(b instanceof LogoList)) return false;
    if (a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i++) if (!equalValues(a.items[i]!, b.items[i]!)) return false;
    return true;
  }
  if (isNumeric(a) && isNumeric(b)) return toExact(a, '').equals(toExact(b, ''));
  return wordText(a, '') === wordText(b, '');
}

/** Numeric ordering for `<`, `>`, `<=` and `>=`. */
export function compareNumbers(a: Value, b: Value, commandName: string): number {
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  if (isDecimal(a) || isDecimal(b) || typeof a === 'string' || typeof b === 'string') {
    return toExact(a, commandName).comparedTo(toExact(b, commandName));
  }
  return toNumber(a, commandName) - toNumber(b, commandName);
}

const NEEDS_ESCAPE = /[\s\\[\]()#]/g;

/** Source text that reads back as this list's contents, for running a list built at run time. */
export function listSource(list: LogoList): string {
  if (list.source !== undefined) return list.source;
  return list.items
    .map((item) => (item instanceof LogoList ? `[${listSource(item)}]` : wordText(item, '').replace(NEEDS_ESCAPE, escapeCharacter)))
    .join(' ');
}

function escapeCharacter(character: string): string {
  return character === '\n' ? '\\n' : `\\${character}`;
}

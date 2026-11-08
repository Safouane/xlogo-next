// SPDX-License-Identifier: Apache-2.0
import type { Op } from './vm';
import type { Token } from './reader';
import { LogoError } from './errors';

export type Value = number | string | LogoList;

/** A list keeps its tokens, and is compiled only when something runs it. */
export class LogoList {
  /** Instructions, filled in the first time the list runs. */
  code: Op[] | undefined;

  constructor(
    readonly items: Value[],
    readonly tokens: Token[],
  ) {}
}

export function toNumber(value: Value, commandName: string): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (value.trim() !== '' && Number.isFinite(parsed)) return parsed;
  }
  throw new LogoError('error.wrongType', `${commandName}: ${formatValue(value)}`);
}

export function formatValue(value: Value): string {
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'string') return value;
  return `[${value.items.map(formatValue).join(' ')}]`;
}

/** The printed form of a top-level value: a list prints without its outer brackets. */
export function formatForPrint(value: Value): string {
  if (value instanceof LogoList) return value.items.map(formatValue).join(' ');
  return formatValue(value);
}

/**
 * Double-precision display only. The exact-decimal rules of section 3.8 belong
 * to the core-language milestone.
 */
function formatNumber(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e7) return String(value);
  const magnitude = Math.abs(value);
  if (magnitude !== 0 && (magnitude >= 1e7 || magnitude < 0.001)) {
    const [mantissa = '', exponent = ''] = value.toExponential().split('e');
    const shown = mantissa.includes('.') ? mantissa : `${mantissa}.0`;
    return `${shown}E${exponent.replace('+', '')}`;
  }
  return String(value);
}

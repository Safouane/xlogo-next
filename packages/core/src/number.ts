// SPDX-License-Identifier: Apache-2.0
import Decimal from 'decimal.js';

/**
 * Number rules of specification section 3.8.
 *
 * A number has one of three forms:
 * - a word, such as `"1.50"` read from a program, which keeps its spelling;
 * - a JavaScript `number`, a double-precision result such as `1/3`, printed
 *   in the Java style (`1.0E7`, `0.3333333333333333`);
 * - an exact `Decimal`, the result of `+`, `-`, `*` and the whole-number
 *   operations, printed as a plain decimal with no exponent.
 *
 * An exact result that prints the same as a double is stored as a double, so
 * that ordinary whole numbers below 10 million stay plain numbers.
 */

/** Exact decimal arithmetic for `+`, `-` and `*`. */
export const Exact = Decimal.clone({
  precision: 1000,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9e15,
  toExpPos: 9e15,
  modulo: Decimal.ROUND_DOWN,
});
export type Exact = Decimal;

export const isDecimal = (value: unknown): value is Decimal => Decimal.isDecimal(value);

/** A word that reads as a number. Hexadecimal, `Infinity` and `NaN` are words. */
const NUMBER_TEXT = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
/** A literal such as `1.0` or `20.00`, which prints without its zero fraction. */
const WHOLE_WITH_ZERO_FRACTION = /^-?\d+\.0+$/;

export function isNumberText(text: string): boolean {
  return NUMBER_TEXT.test(text);
}

/** Java's `Double.toString`, except that whole numbers print without `.0`. */
export function formatDouble(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e-3 && magnitude < 1e7) return String(value);
  const [mantissa = '', exponent = ''] = value.toExponential().split('e');
  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${exponent.replace('+', '')}`;
}

export function formatExact(value: Decimal): string {
  return value.isZero() ? '0' : value.toFixed();
}

/**
 * The value a numeric token in a program stands for. It stays a word, so its
 * spelling survives, unless a plain double prints identically.
 */
export function literalValue(text: string): number | string {
  if (WHOLE_WITH_ZERO_FRACTION.test(text)) return Number(text.slice(0, text.indexOf('.')));
  const parsed = Number(text);
  return formatDouble(parsed) === text ? parsed : text;
}

/** Stores an exact result as a double when the two print the same. */
export function exactResult(value: Decimal): number | Decimal {
  const asDouble = value.toNumber();
  if (Number.isInteger(asDouble) && Math.abs(asDouble) < 1e7) return asDouble === 0 ? 0 : asDouble;
  return formatDouble(asDouble) === formatExact(value) ? asDouble : value;
}

const SEVENTEEN_DIGITS = 16;

/**
 * The `setdigits` modes of section 3.8.
 *
 * - Negative: the default rules above.
 * - 0: every arithmetic result is cut to a whole number.
 * - 1 to 16: arithmetic results are rounded to that many decimal places.
 * - Above 16: arithmetic runs in decimal to that many significant digits.
 */
export class DigitSetting {
  private setting = -1;
  private wide: typeof Decimal | undefined;

  set(digits: number): void {
    this.setting = digits < 0 ? -1 : Math.trunc(digits);
    this.wide =
      this.setting > SEVENTEEN_DIGITS
        ? Decimal.clone({ precision: this.setting, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -9e15, toExpPos: 9e15 })
        : undefined;
  }

  /** What `digits` reports. */
  get reported(): number {
    if (this.setting < 0) return -1;
    return Math.max(this.setting, SEVENTEEN_DIGITS);
  }

  get isDefault(): boolean {
    return this.setting < 0;
  }

  /** The decimal context for settings above 16, used by every arithmetic command. */
  get wideContext(): typeof Decimal | undefined {
    return this.wide;
  }

  /** Applies the cut or rounding of settings 0 to 16 to an arithmetic result. */
  apply(result: number | Decimal): number | Decimal | string {
    const setting = this.setting;
    if (setting < 0) return result;
    if (this.wide) return result;
    if (setting === 0) {
      if (typeof result === 'number') return Math.trunc(result) || 0;
      return exactResult(result.trunc());
    }
    const decimal = typeof result === 'number' ? new Exact(result) : result;
    return exactResult(decimal.toDecimalPlaces(setting, Decimal.ROUND_HALF_UP));
  }

  /**
   * `pi` above 16 digits. Fitted to the one observation, `setdigits 30` giving
   * `3.14159265358979323846264338330`: pi is computed to one digit fewer and
   * then shown to the full width.
   */
  pi(): number | Decimal | string {
    if (!this.wide) return this.apply(Math.PI);
    const narrower = Decimal.clone({ precision: this.setting - 1, rounding: Decimal.ROUND_HALF_UP });
    return narrower.acos(-1).toPrecision(this.setting);
  }
}

// SPDX-License-Identifier: Apache-2.0
import Decimal from 'decimal.js';
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import { exactResult } from '../number';
import { compareNumbers, toExact, toNumber, type Value, wrongType } from '../values';
import type { Vm } from '../vm';
import { integerInput, numberInput } from './args';

/**
 * Arithmetic, prefix `math` (section 6.8), with the number rules of 3.8:
 * `+`, `-`, `*` and the whole-number operations are exact; division, powers,
 * roots, logarithms and trigonometry use doubles, or decimals to n digits
 * when `setdigits` is above 16.
 */

type Exact = (a: Decimal, b: Decimal) => Decimal;
type Fast = (a: number, b: number) => number;

/** Exact binary arithmetic with a fast path for small whole numbers. */
function exactBinary(vm: Vm, a: Value, b: Value, name: string, fast: Fast, exact: Exact): Value {
  const wide = vm.digits.wideContext;
  if (wide) return exact(new wide(toExact(a, name)), new wide(toExact(b, name)));
  if (typeof a === 'number' && typeof b === 'number' && Number.isInteger(a) && Number.isInteger(b)) {
    const result = fast(a, b);
    if (Number.isSafeInteger(result) && Math.abs(result) < 1e7) return vm.digits.isDefault ? result : vm.digits.apply(result);
  }
  return vm.digits.apply(exactResult(exact(toExact(a, name), toExact(b, name))));
}

/** Exact sum, ignoring `setdigits`, for loop counters. */
export function addExact(a: Value, b: Value, name: string): Value {
  if (typeof a === 'number' && typeof b === 'number' && Number.isInteger(a) && Number.isInteger(b)) {
    const result = a + b;
    if (Number.isSafeInteger(result) && Math.abs(result) < 1e7) return result;
  }
  return exactResult(toExact(a, name).plus(toExact(b, name)));
}

/** Folds the general form, `(sum 1 2 3)`. */
function fold(vm: Vm, args: readonly Value[], name: string, start: number, fast: Fast, exact: Exact): Value {
  if (args.length === 0) return start;
  let total = args[0]!;
  // Check the type of a single input too.
  if (args.length === 1) toExact(total, name);
  for (let i = 1; i < args.length; i++) total = exactBinary(vm, total, args[i]!, name, fast, exact);
  return total;
}

type Unary = (x: number) => number;
type WideUnary = (x: Decimal, wide: typeof Decimal) => Decimal;

/** A double-precision function, or its decimal counterpart above 16 digits. */
function inexact(vm: Vm, value: Value, name: string, fast: Unary, wideForm: WideUnary): Value {
  const wide = vm.digits.wideContext;
  if (wide) return wideForm(new wide(toExact(value, name)), wide);
  return vm.digits.apply(fast(toNumber(value, name)));
}

const RADIANS = Math.PI / 180;
const widePi = (wide: typeof Decimal): Decimal => wide.acos(-1);
const toWideRadians = (x: Decimal, wide: typeof Decimal): Decimal => x.times(widePi(wide)).dividedBy(180);
const toWideDegrees = (x: Decimal, wide: typeof Decimal): Decimal => x.times(180).dividedBy(widePi(wide));

function checkedDivisor(vm: Vm, value: Value, name: string): void {
  if (toExact(value, name).isZero()) throw new LogoError('error.divideByZero', name);
}

function domain(name: string, value: Value, ok: boolean): void {
  if (!ok) throw wrongType(name, value);
}

/** `round` sends halves upward: 2.5 gives 3 and -2.5 gives -2 (section 3.8). */
function roundHalfUp(vm: Vm, value: Value, name: string): Value {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  return exactResult(toExact(value, name).toDecimalPlaces(0, Decimal.ROUND_HALF_CEIL)) as Value;
}

function truncate(value: Value, name: string): Value {
  if (typeof value === 'number') return Math.trunc(value) || 0;
  return exactResult(toExact(value, name).trunc());
}

function negate(vm: Vm, value: Value, name: string): Value {
  if (typeof value === 'number') return -value || 0;
  const wide = vm.digits.wideContext;
  if (wide) return new wide(toExact(value, name)).negated();
  return exactResult(toExact(value, name).negated());
}

const sum: Fast = (a, b) => a + b;
const exactSum: Exact = (a, b) => a.plus(b);
const product: Fast = (a, b) => a * b;
const exactProduct: Exact = (a, b) => a.times(b);

const compare = (key: string, test: (order: number) => boolean): Command =>
  reporter('math', key, 2, (vm, a, n) => vm.bool(test(compareNumbers(a[0]!, a[1]!, n))));

export const mathCommands: readonly Command[] = [
  reporter('math', 'sum', 2, (vm, a, n) => fold(vm, a, n, 0, sum, exactSum), { variadic: true }),
  reporter('math', 'difference', 2, (vm, a, n) =>
    exactBinary(vm, a[0]!, a[1]!, n, (x, y) => x - y, (x, y) => x.minus(y)),
  ),
  reporter('math', 'minus', 1, (vm, a, n) => negate(vm, a[0]!, n)),
  reporter('math', 'product', 2, (vm, a, n) => fold(vm, a, n, 1, product, exactProduct), { variadic: true }),
  reporter('math', 'divide', 2, (vm, a, n) => {
    checkedDivisor(vm, a[1]!, n);
    const wide = vm.digits.wideContext;
    if (wide) return new wide(toExact(a[0]!, n)).dividedBy(new wide(toExact(a[1]!, n)));
    return vm.digits.apply(numberInput(a, 0, n) / numberInput(a, 1, n));
  }),
  reporter('math', 'quotient', 2, (vm, a, n) => {
    checkedDivisor(vm, a[1]!, n);
    return exactBinary(vm, a[0]!, a[1]!, n, (x, y) => (x - (x % y)) / y, (x, y) => x.dividedBy(y).trunc());
  }),
  reporter('math', 'remainder', 2, (vm, a, n) => {
    checkedDivisor(vm, a[1]!, n);
    return exactBinary(vm, a[0]!, a[1]!, n, (x, y) => (x % y) + 0, (x, y) => x.modulo(y));
  }),
  reporter('math', 'modulo', 2, (vm, a, n) => {
    checkedDivisor(vm, a[1]!, n);
    return exactBinary(
      vm,
      a[0]!,
      a[1]!,
      n,
      (x, y) => {
        const r = x % y;
        return r !== 0 && r < 0 !== y < 0 ? r + y : r + 0;
      },
      (x, y) => {
        const r = x.modulo(y);
        return !r.isZero() && r.isNegative() !== y.isNegative() ? r.plus(y) : r;
      },
    );
  }),
  reporter('math', 'round', 1, (vm, a, n) => roundHalfUp(vm, a[0]!, n)),
  reporter('math', 'integer', 1, (_vm, a, n) => truncate(a[0]!, n)),
  reporter('math', 'power', 2, (vm, a, n) => {
    const wide = vm.digits.wideContext;
    if (wide) return new wide(toExact(a[0]!, n)).toPower(new wide(toExact(a[1]!, n)));
    const base = numberInput(a, 0, n);
    const exponent = numberInput(a, 1, n);
    // Avoid platform libm drift such as Math.pow(10, -5) === 9.999999999999999e-6 on Linux glibc.
    const result = base === 10 && Number.isInteger(exponent) && exponent >= -323 && exponent <= 308 ? Number(`1e${exponent}`) : Math.pow(base, exponent);
    return vm.digits.apply(result);
  }),
  reporter('math', 'squareroot', 1, (vm, a, n) => {
    domain(n, a[0]!, numberInput(a, 0, n) >= 0);
    return inexact(vm, a[0]!, n, Math.sqrt, (x) => x.squareRoot());
  }),
  reporter('math', 'log', 1, (vm, a, n) => {
    domain(n, a[0]!, numberInput(a, 0, n) > 0);
    return inexact(vm, a[0]!, n, Math.log, (x) => x.naturalLogarithm());
  }),
  reporter('math', 'log10', 1, (vm, a, n) => {
    domain(n, a[0]!, numberInput(a, 0, n) > 0);
    return inexact(vm, a[0]!, n, Math.log10, (x) => x.log(10));
  }),
  reporter('math', 'exp', 1, (vm, a, n) => inexact(vm, a[0]!, n, Math.exp, (x) => x.naturalExponential())),
  reporter('math', 'sine', 1, (vm, a, n) =>
    inexact(vm, a[0]!, n, (x) => Math.sin(x * RADIANS), (x, w) => toWideRadians(x, w).sine()),
  ),
  reporter('math', 'cosine', 1, (vm, a, n) =>
    inexact(vm, a[0]!, n, (x) => Math.cos(x * RADIANS), (x, w) => toWideRadians(x, w).cosine()),
  ),
  reporter('math', 'tangent', 1, (vm, a, n) =>
    inexact(vm, a[0]!, n, (x) => Math.tan(x * RADIANS), (x, w) => toWideRadians(x, w).tangent()),
  ),
  reporter('math', 'arccosine', 1, (vm, a, n) => {
    domain(n, a[0]!, Math.abs(numberInput(a, 0, n)) <= 1);
    return inexact(vm, a[0]!, n, (x) => Math.acos(x) / RADIANS, (x, w) => toWideDegrees(x.inverseCosine(), w));
  }),
  reporter('math', 'arcsine', 1, (vm, a, n) => {
    domain(n, a[0]!, Math.abs(numberInput(a, 0, n)) <= 1);
    return inexact(vm, a[0]!, n, (x) => Math.asin(x) / RADIANS, (x, w) => toWideDegrees(x.inverseSine(), w));
  }),
  reporter('math', 'arctangent', 1, (vm, a, n) =>
    inexact(vm, a[0]!, n, (x) => Math.atan(x) / RADIANS, (x, w) => toWideDegrees(x.inverseTangent(), w)),
  ),
  reporter('math', 'pi', 0, (vm) => vm.digits.pi()),
  reporter('math', 'random', 1, (vm, a, n) => {
    const limit = integerInput(a, 0, n);
    if (limit < 1) throw wrongType(n, a[0]!);
    return Math.floor(vm.host.random() * limit);
  }),
  reporter('math', 'alea', 0, (vm) => vm.host.random()),
  reporter('math', 'absolute', 1, (vm, a, n) => {
    const value = a[0]!;
    if (typeof value === 'number') return Math.abs(value);
    return toExact(value, n).isNegative() ? negate(vm, value, n) : exactResult(toExact(value, n));
  }),
  command('math', 'setdigits', 1, (vm, a, n) => vm.digits.set(integerInput(a, 0, n))),
  reporter('math', 'digits', 0, (vm) => vm.digits.reported),
  compare('greater?', (order) => order > 0),
  compare('greaterorequal?', (order) => order >= 0),
  compare('less?', (order) => order < 0),
  compare('lessorequal?', (order) => order <= 0),
];

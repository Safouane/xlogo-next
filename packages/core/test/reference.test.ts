// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LogoError } from '../src/index';
import { session } from './harness';

/**
 * Conformance with the behaviour captured from old XLogo, read directly from
 * `test-data/XLogo-Next-Reference-Data`. Expression rows are run as
 * `make "r <expr>`, the wrapper every row fits (decision D4, to be confirmed
 * by the specifier). `ERROR` matches any Logo error, since error keys are
 * not captured yet (item C5).
 */

const root = join(import.meta.dirname, '../../../test-data/XLogo-Next-Reference-Data');
const load = <T>(name: string): T => JSON.parse(readFileSync(join(root, name), 'utf8')) as T;

const first = load<Record<string, unknown>>('observations.json');
const second = load<Record<string, unknown>>('observations-2.json');

/**
 * Deliberate differences from a captured row. Section 6.8 adds the named
 * comparisons to English, where old XLogo had none (decision D2).
 */
const overrides: Readonly<Record<string, string>> = {
  'primitive? "greater?': 'true',
  'primitive? "greaterp': 'true',
  'primitive? "less?': 'true',
};

function expectRow(expression: string, expected: string): void {
  const wanted = overrides[expression] ?? expected;
  const engine = session();
  if (wanted === 'ERROR') {
    expect(() => engine.value(expression), expression).toThrow(LogoError);
  } else {
    expect(engine.value(expression), expression).toBe(wanted);
  }
}

describe('captured expressions', () => {
  for (const group of ['C2', 'C3', 'C4', 'C7', 'C11']) {
    const rows = Object.entries(first[group] as Record<string, string>);
    it.each(rows)(`${group}: %s gives %s`, expectRow);
  }
  it.each(Object.entries(second.expr as Record<string, string>))('observations-2: %s gives %s', expectRow);
});

describe('captured statements', () => {
  const statements = first.statements as Record<string, string>;
  const stmt = second.stmt as Record<string, string>;

  it('setdigits 30 gives 1/3 and pi to 30 significant digits', () => {
    const engine = session();
    engine.run('setdigits 30');
    expect(engine.value('1/3')).toBe(statements.C4_digits30_third);
    expect(engine.value('pi')).toBe(statements.C4_digits30_pi);
    expect(engine.value('digits')).toBe(stmt.digits_after_30);
  });

  it('setdigits 5 rounds results to 5 decimal places', () => {
    const engine = session();
    engine.run('setdigits 5');
    expect(engine.value('list 1/3 22/7')).toBe(statements.C4_digits5);
    expect(engine.value('digits')).toBe(statements.C4_digits_query);
    expect(engine.value('digits')).toBe(stmt.digits_after_5);
  });

  it('digits reports 16 at setdigits 0 and -1 by default or when negative', () => {
    const engine = session();
    expect(engine.value('digits')).toBe(statements.C4_default_digits);
    engine.run('setdigits 0');
    expect(engine.value('digits')).toBe(stmt.digits_after_0);
    engine.run('setdigits -3');
    expect(engine.value('digits')).toBe(stmt.digits_after_neg);
  });

  // Rows whose program text is not in the reference data (decision D4).
  // They are skipped, not guessed, until the specifier commits the programs.
  for (const name of [
    'C4_digits0',
    'C_stop_in_repeat',
    'C_for_end',
    'C_scope_local_invisible',
    'C_true_print',
    'C12_files',
    'C12_listflow',
    'C_home_dir',
  ]) {
    it.todo(`statements.${name} = ${JSON.stringify(statements[name])}: program text needed`);
  }
  it.todo(`C13 = ${JSON.stringify(first.C13)}: program text needed`);
  it.todo(`stmt.digits0_values = ${JSON.stringify(stmt.digits0_values)}: program text needed`);
  it.todo(`flow_two_lines_one_session = ${JSON.stringify(second.flow_two_lines_one_session)}: program text needed`);
});

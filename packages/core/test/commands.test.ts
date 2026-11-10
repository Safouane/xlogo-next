// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { formatDouble } from '../src/index';
import { printed, session } from './harness';

/** Commands of sections 6.8 to 6.12 and 6.18. Expected values come from the specification. */

const value = (expression: string): string => session().value(expression);

describe('number formatting (section 3.8)', () => {
  it('prints doubles in the Java style, without .0 when whole', () => {
    expect(formatDouble(7)).toBe('7');
    expect(formatDouble(0.5)).toBe('0.5');
    expect(formatDouble(1e7)).toBe('1.0E7');
    expect(formatDouble(1.8446744073709552e19)).toBe('1.8446744073709552E19');
    expect(formatDouble(1e-6)).toBe('1.0E-6');
    expect(formatDouble(-2.5e-4)).toBe('-2.5E-4');
    expect(formatDouble(0.001)).toBe('0.001');
  });

  it('keeps + - * exact and large exact results in plain form', () => {
    expect(value('0.1+0.2')).toBe('0.3');
    expect(value('123456789*1000')).toBe('123456789000');
    expect(value('0.001*0.001')).toBe('0.000001');
  });

  it('cuts every result to a whole number at setdigits 0', () => {
    const engine = session();
    engine.run('setdigits 0');
    expect(engine.value('7/2')).toBe('3');
    expect(engine.value('2.5+0')).toBe('2');
  });

  it('rounds results to n places at setdigits 1 to 16', () => {
    const engine = session();
    engine.run('setdigits 5');
    expect(engine.value('22/7')).toBe('3.14286');
  });
});

describe('arithmetic (section 6.8)', () => {
  it('follows the remainder and modulo table', () => {
    const rows = [
      [17, 5, '2', '2'],
      [-17, 5, '-2', '3'],
      [17, -5, '2', '-3'],
      [-17, -5, '-2', '-2'],
    ] as const;
    for (const [a, b, remainder, modulo] of rows) {
      expect(value(`remainder ${a < 0 ? `(${a})` : a} ${b < 0 ? `(${b})` : b}`)).toBe(remainder);
      expect(value(`modulo ${a < 0 ? `(${a})` : a} ${b < 0 ? `(${b})` : b}`)).toBe(modulo);
    }
    expect(value('remainder 7.5 2')).toBe('1.5');
  });

  it('rounds halves upward and cuts toward zero', () => {
    expect(value('(list round 2.5 round -2.5 round 2.4 integer 2.9 integer -2.9 quotient -15 6)')).toBe('[ 3 -2 2 2 -2 -2 ]');
  });

  it('computes powers, roots, logarithms and degrees', () => {
    expect(value('power 2 10')).toBe('1024');
    expect(value('sqrt 16')).toBe('4');
    expect(value('log10 1000')).toBe('3');
    expect(value('log exp 2')).toBe('2');
    expect(value('acos 0')).toBe('90');
    expect(value('asin 1')).toBe('90');
    expect(value('atan 1')).toBe('45');
    expect(value('abs -3.5')).toBe('3.5');
    expect(value('minus 4')).toBe('-4');
  });

  it('refuses inputs outside a function domain', () => {
    expect(session().errorOf('print sqrt -1')).toBe('error.wrongType');
    expect(session().errorOf('print log 0')).toBe('error.wrongType');
    expect(session().errorOf('print acos 2')).toBe('error.wrongType');
    expect(session().errorOf('print quotient 1 0')).toBe('error.divideByZero');
    expect(session().errorOf('print modulo 1 0')).toBe('error.divideByZero');
  });

  it('draws random numbers from the host', () => {
    const engine = session();
    engine.host.randomValue = 0.99;
    expect(engine.value('random 10')).toBe('9');
    expect(engine.value('alea')).toBe('0.99');
    expect(engine.errorOf('print random 0')).toBe('error.wrongType');
  });

  it('compares with operators and the named forms', () => {
    expect(value('(list 2 > 1 2 < 1 2 >= 2 2 <= 1 greater? 3 2 lessp 3 2 greaterorequal? 1 1 lessorequalp 1 2)')).toBe(
      '[ true false true false true false true true ]',
    );
    expect(value('100000000000000000001 > 100000000000000000000')).toBe('true');
  });
});

describe('logic and tests (section 6.9)', () => {
  it('tests kinds of value', () => {
    expect(value('(list word? "a word? [a] number? "12 number? "1e3 number? "x integer? 4 integer? 4.5 list? [] empty? " empty? [])')).toBe(
      '[ true false true true false true false true true true ]',
    );
  });

  it('compares values', () => {
    expect(value('(list equal? 1.50 1.5 equal? "a "A equal? [a [b]] [a [b]] before? "apple "banana not "true)')).toBe(
      '[ true false true true false ]',
    );
  });

  it('finds members of lists and letters of words', () => {
    expect(value('(list member? "b [a b] member? "c [a b] member? "e "hello member? [a] [[a] b])')).toBe('[ true false true true ]');
  });

  it('knows primitives, procedures and variables', () => {
    const engine = session();
    engine.run('to f\nend\nmake "v 1');
    expect(engine.value('(list primitive? "fd primitive? "f procedure? "f procedure? "fd variable? "v variable? "w)')).toBe(
      '[ true false true false true false ]',
    );
  });
});

describe('words and lists (section 6.10)', () => {
  it('treats a number as a word', () => {
    expect(value('first 12')).toBe('1');
    expect(value('count 1.50')).toBe('4');
  });

  it('builds words and lists', () => {
    expect(value('word "ab 12')).toBe('ab12');
    expect(value('list [a] "b')).toBe('[ [ a ] b ]');
    expect(value('sentence [a [b]] [c]')).toBe('[ a [ b ] c ]');
    expect(value('fput "a [b c]')).toBe('[ a b c ]');
    expect(value('lput "d [b c]')).toBe('[ b c d ]');
    expect(value('reverse [a b c]')).toBe('[ c b a ]');
    expect(value('reverse "abc')).toBe('cba');
  });

  it('takes items, first, last and the rest', () => {
    expect(value('(list item 2 [a b c] item 3 "hello first [a b] last "xyz butfirst "abc butlast [a b c])')).toBe(
      '[ b l a z bc [ a b ] ]',
    );
    expect(session().errorOf('print first []')).toBe('error.wrongType');
    expect(session().errorOf('print item 4 [a b c]')).toBe('error.wrongType');
  });

  it('replaces, inserts and removes elements', () => {
    expect(value('setitem [a b c] 2 "x')).toBe('[ a x c ]');
    expect(value('replace [a b c] 3 "x')).toBe('[ a b x ]');
    expect(value('additem [a b c] 4 "d')).toBe('[ a b c d ]');
    expect(value('additem [a b c] 1 "z')).toBe('[ z a b c ]');
    expect(value('remove "a [a b a c]')).toBe('[ b c ]');
  });

  it('reports the tail from a member, or the false word', () => {
    expect(value('member "b [a b c]')).toBe('[ b c ]');
    expect(value('member "z [a b c]')).toBe('false');
    expect(value('member "l "hello')).toBe('llo');
  });

  it('counts and converts characters', () => {
    expect(value('count [a [b c] d]')).toBe('3');
    expect(value('unicode "A')).toBe('65');
    expect(value('char 97')).toBe('a');
  });

  it('picks with the host random source', () => {
    const engine = session();
    engine.host.randomValue = 0.5;
    expect(engine.value('pick [a b c d]')).toBe('c');
  });
});

describe('workspace (section 6.12)', () => {
  it('reads variables by name with thing', () => {
    expect(printed('make "x 5 print thing "x')).toEqual(['5']);
  });

  it('defines procedures from lists and reports their text', () => {
    const engine = session();
    engine.run('define "add [[a b [c 10]] [output :a + :b + :c]]');
    expect(engine.value('(add 1 2 3)')).toBe('6');
    expect(engine.value('add 1 2')).toBe('13');
    expect(engine.value('text "add')).toBe('[ [ a b [ c 10 ] ] [ output :a + :b + :c ] ]');
  });

  it('lists and erases procedures, variables and property lists', () => {
    const engine = session();
    engine.run('to f\nend\nmake "v 1 pprop "p "k 2');
    // `value` sets :r only after evaluating, so the first listing has no r.
    expect(engine.value('contents')).toBe('[ [ f ] [ v ] [ p ] ]');
    engine.run('erp "f erv "v erpl "p');
    expect(engine.value('(list procedures variables propertylists)')).toBe('[ [ ] [ r ] [ ] ]');
    engine.run('to g\nend\nmake "w 1 eraseall');
    expect(engine.value('contents')).toBe('[ [ ] [ ] [ ] ]');
  });

  it('keeps property lists', () => {
    const engine = session();
    engine.run('pprop "box "colour "red pprop "box "size 3');
    expect(engine.value('gprop "box "colour')).toBe('red');
    expect(engine.value('gprop "box "weight')).toBe('[ ]');
    expect(engine.value('plist "box')).toBe('[ colour red size 3 ]');
    engine.run('rprop "box "colour');
    expect(engine.value('plist "box')).toBe('[ size 3 ]');
  });

  it('lists one list of aliases per built-in command', () => {
    const engine = session();
    engine.run('make "p primitives');
    const all = engine.vm.variable('p');
    expect(engine.value('count :p')).toBe(String(Object.keys(engine.vm.language.names).length));
    expect(all).toBeDefined();
    expect(engine.value('member? [fd forward] :p')).toBe('true');
  });

  it('reports the interface commands as not available yet', () => {
    expect(session().errorOf('edall')).toBe('error.notAvailable');
    expect(session().errorOf('bye')).toBe('error.notAvailable');
  });
});

describe('history text (section 6.6)', () => {
  it('prints with print and continues the line with write', () => {
    expect(session().run('write "a write [b c] print "d').host.history).toBe('ab cd\n');
  });
});

describe('time (section 6.18)', () => {
  it('waits n sixtieths of a second', () => {
    expect(session().run('wait 30').host.sleeps).toEqual([500]);
  });

  it('runs a countdown without pausing', () => {
    const engine = session();
    engine.run('countdown 2');
    expect(engine.value('endcountdown?')).toBe('false');
    engine.host.clock += 2000;
    expect(engine.value('endcountdown?')).toBe('true');
  });

  it('reports date, time and seconds since start', () => {
    const engine = session();
    const now = new Date(engine.host.clock);
    expect(engine.value('date')).toBe(`[ ${now.getDate()} ${now.getMonth() + 1} ${now.getFullYear()} ]`);
    expect(engine.value('time')).toBe(`[ ${now.getHours()} ${now.getMinutes()} ${now.getSeconds()} ]`);
    engine.host.clock += 4500;
    expect(engine.value('pasttime')).toBe('4');
  });
});

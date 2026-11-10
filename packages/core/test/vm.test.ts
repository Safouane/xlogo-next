// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { languageFor } from '../../locales/src/index';
import { coreCommands, LogoError, Vm } from '../src/index';
import { printed, session, TestHost } from './harness';

/**
 * Reader and evaluator, sections 3.2 to 3.7 and 3.9. Expected values here
 * come from the specification, not from captured data.
 */

describe('reading source text', () => {
  it('runs prefix commands without spaces around delimiters', () => {
    expect(session().run('repeat 2[fd 100 rt 90]').host.moves).toEqual(['fd 100', 'rt 90', 'fd 100', 'rt 90']);
  });

  it('ignores the case of command names but keeps the case of words', () => {
    expect(printed('PRINT "Hello Print [Big World]')).toEqual(['Hello', 'Big World']);
  });

  it('treats # as a comment to the end of the line', () => {
    expect(printed('print 1 # print 2\nprint 3')).toEqual(['1', '3']);
  });

  it('applies the backslash escapes', () => {
    expect(printed('print "a\\ b')).toEqual(['a b']);
    expect(printed('print "c:\\\\My\\ Folder')).toEqual(['c:\\My Folder']);
    expect(printed('print "x\\ny')).toEqual(['x', 'y']);
    expect(printed('print "\\(\\)\\[\\]\\#')).toEqual(['()[]#']);
    expect(printed('print "a\\qb')).toEqual(['aqb']);
  });

  it('keeps list contents unevaluated, with nested lists printed in brackets', () => {
    expect(printed('print [fd 10 [a b] :x]')).toEqual(['fd 10 [ a b ] :x']);
    expect(printed('print []')).toEqual(['']);
    expect(printed('print [[]]')).toEqual(['[ ]']);
  });

  it('keeps the spelling of numbers until arithmetic uses them', () => {
    expect(printed('print 1.50 print 1e3 print 1.0 print 1.50 + 0')).toEqual(['1.50', '1e3', '1', '1.5']);
  });

  it('reports unbalanced brackets', () => {
    expect(session().errorOf('print [a')).toBe('error.syntax');
    expect(session().errorOf('print a]')).toBe('error.syntax');
    expect(session().errorOf('print (1')).toBe('error.syntax');
  });
});

describe('evaluation', () => {
  it('reads - after a value as subtraction', () => {
    expect(session().run('fd 200 -10').host.moves).toEqual(['fd 190']);
    expect(session().errorOf('make "a -5')).toBe('error.missingInput');
  });

  it('reads - as negation after a command name, an operator or an opening parenthesis', () => {
    expect(printed('print list -1 2 print 2*-3 print (-5)')).toEqual(['-1 2', '-6', '-5']);
  });

  it('applies operator precedence, equal levels left to right', () => {
    expect(printed('print 1=1 | 2=3 & 2=3 print 2+3*4 print 10-2-3')).toEqual(['false', '14', '5']);
  });

  it('accepts the general form for the eight listed commands', () => {
    expect(
      printed('print (sum 1 2 3 4) (print 1 2 3) print (product 2 3 4) print (word "a "b "c) print (list 1) print (sentence [a] "b [c d])'),
    ).toEqual(['10', '1 2 3', '24', 'abc', '1', 'a b c d']);
    expect(printed('print (and "true "true "false) print (or "false "false "true)')).toEqual(['false', 'true']);
  });

  it('names an unused value', () => {
    try {
      session().run('sum 1 2');
      expect.unreachable();
    } catch (error) {
      expect((error as LogoError).key).toBe('error.unusedValue');
      expect((error as LogoError).detail).toBe('3');
    }
  });

  it('reports the error conditions of 3.9', () => {
    expect(session().errorOf('frobnicate')).toBe('error.unknownName');
    expect(session().errorOf('print')).toBe('error.missingInput');
    expect(session().errorOf('print sum 1')).toBe('error.missingInput');
    expect(session().errorOf('print fd 10')).toBe('error.missingInput');
    expect(session().errorOf('print sum "a 1')).toBe('error.wrongType');
    expect(session().errorOf('print 1/0')).toBe('error.divideByZero');
    expect(session().errorOf('print :nothing')).toBe('error.undefinedVariable');
  });

  it('runs statements before an error is reached', () => {
    const engine = session();
    expect(engine.errorOf('print 1 frobnicate')).toBe('error.unknownName');
    expect(engine.host.lines).toEqual(['1']);
  });

  it('compiles a statement again when a procedure it names is defined at run time', () => {
    expect(printed('define "greet [[] [print "hi]] greet')).toEqual(['hi']);
  });

  it('reports a command of a later phase as not available yet', () => {
    expect(session().errorOf('setxy 10 10')).toBe('error.notAvailable');
  });
});

describe('if (section 3.4)', () => {
  it('takes a second list only when a bracket literally follows', () => {
    expect(printed('if 1=1 [print "yes] [print "no] if 1=2 [print "yes] [print "no]')).toEqual(['yes', 'no']);
  });

  it('does not see a second list that comes from a variable', () => {
    expect(session().errorOf('make "a [print "yes] make "b [print "no] if 1=2 :a :b')).toBe('error.unusedValue');
    expect(printed('make "a [print "yes] make "b [print "no] ifelse 1=2 :a :b')).toEqual(['no']);
  });

  it('accepts only the true and false words as conditions', () => {
    expect(session().errorOf('if 1 [print 1]')).toBe('error.wrongType');
    expect(printed('if "TRUE [print 1]')).toEqual(['1']);
  });
});

describe('procedures (section 3.6)', () => {
  it('defines procedures with to and end, and returns values with output', () => {
    expect(printed('to double :n\noutput :n * 2\nend\nprint double 21')).toEqual(['42']);
  });

  it('supplies optional inputs only in the general form', () => {
    const program = 'to show :a [:b 10] [:c :a + 1]\nprint (list :a :b :c)\nend\n';
    expect(printed(`${program}show 1 (show 1 2) (show 1 2 3)`)).toEqual(['1 10 2', '1 2 2', '1 2 3']);
    expect(session().errorOf(`${program}(show)`)).toBe('error.missingInput');
  });

  it('reports a procedure that outputs nothing where a value is needed', () => {
    expect(session().errorOf('to nothing\nend\nprint nothing')).toBe('error.missingInput');
  });

  it('reports a value a procedure outputs to nobody', () => {
    expect(session().errorOf('to one\noutput 1\nend\none')).toBe('error.unusedValue');
  });

  it('refuses a procedure named like a built-in command', () => {
    expect(session().errorOf('to fd\nend')).toBe('error.isPrimitive');
  });

  it('reports to without end', () => {
    expect(session().errorOf('to broken\nprint 1')).toBe('error.syntax');
  });

  it('handles deep recursion without the JavaScript stack, up to the configured limit', () => {
    const program = 'to descend :n\nif :n = 0 [output 0]\noutput descend :n - 1\nend\n';
    expect(session('en', { recursionLimit: 50_000 }).run(`${program}print descend 40000`).host.lines).toEqual(['0']);
    expect(session('en', { recursionLimit: 100 }).errorOf(`${program}print descend 200`)).toBe('error.recursionLimit');
  });

  it('records the procedure an error happened in', () => {
    try {
      session().run('to broken\nprint :missing\nend\nbroken');
      expect.unreachable();
    } catch (error) {
      expect((error as LogoError).procedure).toBe('broken');
    }
  });
});

describe('variables (section 3.7)', () => {
  it('hides a local from the procedures it calls', () => {
    const program = 'to outer\nlocalmake "x 5\ninner\nend\nto inner\nprint variable? "x\nend\nouter';
    expect(printed(program)).toEqual(['false']);
  });

  it('makes inputs local and removes them when the procedure ends', () => {
    expect(printed('to f :x\nprint :x\nend\nf 3\nprint variable? "x')).toEqual(['3', 'false']);
  });

  it('writes make to an existing local, otherwise to a global', () => {
    const program = 'make "g 1\nto f\nlocal "g\nmake "g 2\nmake "h 3\nprint :g\nend\nf\nprint :g\nprint :h';
    expect(printed(program)).toEqual(['2', '1', '3']);
  });

  it('reports a local made with no value', () => {
    expect(session().errorOf('to f\nlocal "x\nprint :x\nend\nf')).toBe('error.undefinedVariable');
  });
});

describe('control (section 6.11)', () => {
  it('leaves only the innermost loop on stop, and the procedure outside a loop', () => {
    const program = 'to f\nrepeat 5 [if repcount = 3 [stop] print repcount]\nprint "after\nstop\nprint "never\nend\nf';
    expect(printed(program)).toEqual(['1', '2', 'after']);
  });

  it('ends the whole program on stopall', () => {
    expect(printed('to f\nstopall\nend\nprint 1 f print 2')).toEqual(['1']);
  });

  it('counts repeat iterations from 1', () => {
    expect(printed('repeat 3 [print repcount]')).toEqual(['1', '2', '3']);
  });

  it('runs for with default, negative and fractional steps', () => {
    expect(printed('for [i 1 3] [print :i]')).toEqual(['1', '2', '3']);
    expect(printed('for [i 3 1 -1] [print :i]')).toEqual(['3', '2', '1']);
    expect(printed('make "l [] for [i 1 2 0.5] [make "l lput :i :l] print :l')).toEqual(['1 1.5 2']);
    expect(session().run('for [i 0 1 0.1] [write :i write "\\ ]').host.history).toBe('0 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1 ');
    expect(printed('make "n 2 for [i 1 :n+1] [print :i]')).toEqual(['1', '2', '3']);
    expect(printed('for [i 5 1] [print :i] print "none')).toEqual(['none']);
  });

  it('runs while only while its test is true, possibly never', () => {
    expect(printed('make "i 0 while [:i < 3] [make "i :i + 1 print :i]')).toEqual(['1', '2', '3']);
    expect(printed('while ["false] [print 1] print 2')).toEqual(['2']);
  });

  it('runs repeatwhile and repeatuntil at least once', () => {
    expect(printed('make "i 0 repeatwhile [make "i :i + 1 print :i] [:i < 2]')).toEqual(['1', '2']);
    expect(printed('make "i 0 repeatuntil [make "i :i + 1 print :i] [:i > 0]')).toEqual(['1']);
    expect(printed('dowhile [print 1] ["false]')).toEqual(['1']);
  });

  it('runs foreach over list elements and word letters', () => {
    expect(printed('foreach "x [a [b c] d] [print :x]')).toEqual(['a', 'b c', 'd']);
    expect(printed('foreach "x "abc [write :x] print "')).toEqual(['abc']);
  });

  it('runs forever until stopped', () => {
    expect(printed('make "i 0 forever [make "i :i + 1 if :i > 3 [stop]] print :i')).toEqual(['4']);
  });

  it('runs a list with run', () => {
    expect(printed('run [print 1 print 2] run list "print 3')).toEqual(['1', '2', '3']);
  });

  it('reports output outside a procedure', () => {
    expect(session().errorOf('output 1')).toBe('error.notInProcedure');
  });

  it('traces calls and returned values in the format of 6.11', () => {
    const program = [
      'to times.self :n',
      'output :n * :n',
      'end',
      'to square.area :s',
      'output times.self :s',
      'end',
      'trace',
      'print square.area 3',
    ].join('\n');
    expect(printed(program)).toEqual(['square.area 3', '  times.self 3', '  times.self returns 9', 'square.area returns 9', '9']);
  });
});

describe('time slicing', () => {
  it('stops after the budget and resumes where it left off', () => {
    const host = new TestHost();
    const vm = new Vm(host, coreCommands, languageFor('en'));
    vm.load('repeat 1000 [fd 1 rt 1]');
    expect(vm.runSlice(100)).toBe('running');
    const firstSlice = host.moves.length;
    expect(firstSlice).toBeGreaterThan(0);
    expect(vm.runSlice(100)).toBe('running');
    expect(host.moves.length).toBeGreaterThan(firstSlice);
    while (vm.runSlice(10_000) === 'running');
    expect(host.moves).toHaveLength(2000);
  });

  it('can start a new program after an error', () => {
    const engine = session();
    expect(engine.errorOf('to f\nprint :x\nend\nf')).toBe('error.undefinedVariable');
    expect(engine.run('print 1').host.lines).toEqual(['1']);
  });
});

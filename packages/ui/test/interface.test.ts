// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { createTranslator, englishStrings } from '../../locales/src/ui';
import { errorText } from '../src/error-text';
import { keyCode, mouseEventCode } from '../src/input-state';
import { tokenize, wordBefore } from '../src/logo-tokens';

describe('Logo tokens for colouring', () => {
  const commands = new Set(['repeat', 'fd', 'rt', 'print']);
  const procedures = new Set(['square']);

  it('tells commands, procedures, words, variables, numbers and comments apart', () => {
    const tokens = tokenize('repeat 4 [Square :side] print "hi # done', commands, procedures).filter((token) => token.kind !== 'space');
    expect(tokens.map((token) => `${token.kind}:${token.text}`)).toEqual([
      'command:repeat',
      'number:4',
      'bracket:[',
      'procedure:Square',
      'variable::side',
      'bracket:]',
      'command:print',
      'word:"hi',
      'comment:# done',
    ]);
  });

  it('keeps every character, so the coloured layer lines up with the input', () => {
    const text = 'fd 10+rt  90 ? ;';
    expect(tokenize(text, commands, procedures).map((token) => token.text).join('')).toBe(text);
  });

  it('finds the name being typed for completion', () => {
    expect(wordBefore('repeat 4 [fo', 12)).toEqual({ start: 10, prefix: 'fo' });
    expect(wordBefore('print :si', 9)).toEqual({ start: 9, prefix: '' });
    expect(wordBefore('fd ', 3)).toEqual({ start: 3, prefix: '' });
  });
});

describe('key and mouse codes (6.16)', () => {
  it.each([
    [{ key: 'a', code: 'KeyA' }, 65],
    [{ key: 'Z', code: 'KeyZ' }, 90],
    [{ key: ' ', code: 'Space' }, 32],
    [{ key: 'Enter', code: 'Enter' }, 10],
    [{ key: 'Escape', code: 'Escape' }, 27],
    [{ key: 'ArrowLeft', code: 'ArrowLeft' }, -37],
    [{ key: 'ArrowDown', code: 'ArrowDown' }, -40],
    [{ key: 'ArrowLeft', code: 'Numpad4' }, -226],
    [{ key: 'ArrowUp', code: 'Numpad8' }, -224],
    [{ key: 'ArrowRight', code: 'Numpad6' }, -227],
    [{ key: 'ArrowDown', code: 'Numpad2' }, -225],
    [{ key: 'F1', code: 'F1' }, -112],
    [{ key: 'F12', code: 'F12' }, -123],
    [{ key: 'Shift', code: 'ShiftLeft' }, -16],
    [{ key: 'Control', code: 'ControlLeft' }, -17],
    [{ key: '7', code: 'Digit7' }, 55],
    [{ key: 'é', code: 'Digit2' }, 233],
  ])('maps %o to %i', (event, code) => {
    expect(keyCode(event)).toBe(code);
  });

  it('ignores keys outside the table', () => {
    expect(keyCode({ key: 'AudioVolumeUp', code: 'AudioVolumeUp' })).toBeUndefined();
  });

  it('numbers mouse events from a move, 0, then each button', () => {
    expect(mouseEventCode({ type: 'pointermove', button: -1 })).toBe(0);
    expect(mouseEventCode({ type: 'pointerdown', button: 0 })).toBe(1);
    expect(mouseEventCode({ type: 'pointerdown', button: 1 })).toBe(2);
    expect(mouseEventCode({ type: 'pointerdown', button: 2 })).toBe(3);
  });
});

describe('error messages (3.9)', () => {
  const t = createTranslator('en', englishStrings, {});

  it('words each error from its key and detail', () => {
    expect(errorText(t, { errorKey: 'error.unknownName', detail: 'fdd' })).toBe("I don't know how to do fdd.");
    expect(errorText(t, { errorKey: 'error.wrongType', detail: 'fd: [1 2]' })).toBe("fd doesn't accept [1 2] as input.");
    expect(errorText(t, { errorKey: 'error.missingInput', detail: 'fd' })).toBe('Not enough inputs for fd.');
    expect(errorText(t, { errorKey: 'error.missingInput', detail: '' })).toBe('Not enough inputs.');
    expect(errorText(t, { errorKey: 'error.undefinedVariable', detail: 'size', procedure: 'square' })).toBe(':size has no value. (in square)');
  });

  it('has a message for every key the engine raises, and a fallback for others', () => {
    for (const key of ['unusedValue', 'divideByZero', 'fileNotFound', 'fileAccess', 'badPath', 'fence', 'recursionLimit', 'outOfMemory', 'syntax', 'notInProcedure', 'isPrimitive', 'ambiguousName', 'notAvailable', 'screenTooLarge']) {
      expect(errorText(t, { errorKey: `error.${key}`, detail: 'x' }), key).not.toContain('XLogo-Next had a problem');
    }
    expect(errorText(t, { errorKey: 'error.somethingNew', detail: 'x' })).toBe('XLogo-Next had a problem: error.somethingNew: x');
  });
});

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { languageFor } from '../src/all';
import { translateProgram } from '../src/code-translator';

const en = languageFor('en');
const fr = languageFor('fr');
const de = languageFor('de');

describe('Code Translator (10.3)', () => {
  it('maps full names to full names and abbreviations to the shortest names', () => {
    expect(translateProgram('repeat 4 [forward 100 rt 90]', en, fr)).toBe('repete 4 [avance 100 td 90]');
    expect(translateProgram('repete 4 [av 100 tournedroite 90]', fr, en)).toBe('repeat 4 [fd 100 right 90]');
  });

  it('keeps procedure names, variables, numbers, quoted words and comments', () => {
    const program = ['to square :side', '  repeat 4 [fd :side rt 90] # four sides', 'end', 'square 50 print "forward'].join('\n');
    expect(translateProgram(program, en, fr)).toBe(['pour square :side', '  repete 4 [av :side td 90] # four sides', 'fin', 'square 50 ecris "forward'].join('\n'));
  });

  it('translates true, false and quoted style names', () => {
    expect(translateProgram('if true [setstyle "bold] print "false', en, fr)).toBe('si vrai [fixestyle "gras] ecris "faux');
  });

  it('translates the main-command line of a .lgo file', () => {
    expect(translateProgram(['# Main Command: square 50', 'to square :c', 'end'].join('\n'), en, de)).toBe(
      ['# Hauptkommando square 50', 'lerne square :c', 'Ende'].join('\n'),
    );
  });

  it('translates note names in the list after sequence, and nowhere else', () => {
    expect(translateProgram('sequence [0.5 doh ray+ :+ me- fah] print [la soh]', en, de)).toBe('folge [0.5 do re+ :+ mich- fa] druckezeile [la soh]');
    expect(translateProgram('seq [do re mi] ecris [la mer]', fr, en)).toBe('seq [doh ray me] print [la mer]');
    expect(translateProgram('seq :tune', fr, en)).toBe('seq :tune');
  });

  it('round-trips through another language', () => {
    const program = 'repeat 36 [repeat 4 [forward 200 right 90] right 10]';
    expect(translateProgram(translateProgram(program, en, de), de, en)).toBe(program);
  });
});

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { languageCodes, languageWordsFor } from '../../locales/src/all';
import { BASE_PITCH, MAX_NOTES, noteNameReader, Sequence, SequenceError, SequenceFullError } from '../src/sequence';

const french = noteNameReader({ do: 'do', re: 're', mi: 'mi', fa: 'fa', sol: 'sol', la: 'la', si: 'si' });

/** Pitches and starts of the notes a list makes in a fresh sequence. */
function notesOf(words: string, instrument = 0): { pitch: number; start: number; duration: number; instrument: number }[] {
  const sequence = new Sequence();
  sequence.add(words.split(' ').filter(Boolean), french, instrument);
  return sequence.notes.map((note) => ({ ...note }));
}

describe('the note sequence (6.15)', () => {
  it('plays the base octave from middle C, one second per note by default', () => {
    expect(notesOf('do re mi fa sol la si').map((note) => note.pitch - BASE_PITCH)).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(notesOf('do re mi').map((note) => note.start)).toEqual([0, 1, 2]);
  });

  it('reads sharps, flats, octave shifts and durations', () => {
    expect(notesOf('do+ re- mi')[0]!.pitch).toBe(61);
    expect(notesOf('do+ re- mi')[1]!.pitch).toBe(61);
    // Octave shifts add up, and a later shift down comes back.
    expect(notesOf('do :+ do :++ do :--- do').map((note) => note.pitch)).toEqual([60, 72, 96, 60]);
    // A number sets the duration of all following notes.
    expect(notesOf('0.5 do re 2 mi').map((note) => [note.start, note.duration])).toEqual([
      [0, 0.5],
      [0.5, 0.5],
      [1, 2],
    ]);
  });

  it('starts each list afresh but keeps the cursor, so setindexsequence layers notes', () => {
    const sequence = new Sequence();
    sequence.add(['0.5', 'do', ':+', 're'], french, 0);
    sequence.add(['mi'], french, 40);
    expect(sequence.notes.map((note) => [note.start, note.duration, note.pitch, note.instrument])).toEqual([
      [0, 0.5, 60, 0],
      [0.5, 0.5, 74, 0],
      [1, 1, 64, 40],
    ]);
    expect(sequence.cursor).toBe(2);
    sequence.cursor = 0;
    sequence.add(['sol'], french, 0);
    expect(sequence.notes.at(-1)).toMatchObject({ start: 0, pitch: 67 });
    expect(sequence.length).toBe(2);
    sequence.clear();
    expect([sequence.notes.length, sequence.cursor, sequence.length]).toEqual([0, 0, 0]);
  });

  it('rejects unknown words, zero durations and pitches outside MIDI, adding nothing', () => {
    const sequence = new Sequence();
    for (const words of [['do', 'ut'], ['0'], ['do', '-1'], [':+++++++', 'si'], [':x']]) {
      expect(() => sequence.add(words, french, 0)).toThrow(SequenceError);
    }
    expect(sequence.notes).toEqual([]);
    expect(sequence.cursor).toBe(0);
  });

  it('refuses to grow beyond its limit', () => {
    const sequence = new Sequence();
    const words = Array.from({ length: 1000 }, () => 'do');
    for (let i = 0; i < MAX_NOTES / 1000; i++) sequence.add(words, french, 0);
    expect(() => sequence.add(['do'], french, 0)).toThrow(SequenceFullError);
  });

  it('knows the note names of every language, case and accents included', () => {
    for (const language of languageCodes) {
      const names = languageWordsFor(language).notes;
      const read = noteNameReader(names);
      expect(Object.values(names).map((name) => read(name.toUpperCase()))).toEqual(['do', 'fa', 'la', 'mi', 're', 'si', 'sol']);
    }
    const english = noteNameReader(languageWordsFor('en').notes);
    expect(['doh', 'ray', 'me', 'fah', 'soh', 'lah', 'te'].map(english)).toEqual(['do', 're', 'mi', 'fa', 'sol', 'la', 'si']);
    expect(noteNameReader(languageWordsFor('de').notes)('mich')).toBe('mi');
    expect(noteNameReader(languageWordsFor('hu').notes)('ti')).toBe('si');
  });
});

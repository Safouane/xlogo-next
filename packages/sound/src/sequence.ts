// SPDX-License-Identifier: Apache-2.0

/**
 * The note sequence of section 6.15. `sequence` adds notes at the cursor; the
 * cursor then moves past them, and `setindexsequence` moves it back so that
 * later notes play layered over earlier ones. Pure and free of the browser,
 * so the engine worker and the tests use it directly.
 *
 * Grammar of one `sequence` list:
 * - a note name of the active language (`do re mi …` in French), with `+`
 *   (sharp) or `-` (flat) after it;
 * - `:+`, `:-`, `:++` and the like shift all following notes by that many
 *   octaves, counted from where the previous shift left them;
 * - a number is the duration of all following notes.
 * Duration and octave start afresh with each list: duration 1, base octave.
 */

/** The seven notes of the base octave, by their keys in `language-words.json`. */
export const NOTE_KEYS = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

/** Semitones above the base note, for each note of the base octave. */
const SEMITONES: Readonly<Record<NoteKey, number>> = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

/**
 * Provisional until item C14 is settled: the base octave starts at middle C,
 * and duration 1 lasts one second.
 */
export const BASE_PITCH = 60;
export const SECONDS_PER_DURATION = 1;

/** The 128 instruments of General MIDI, numbered from 0. */
export const INSTRUMENT_COUNT = 128;
/** A sequence can't grow beyond this many notes, so a runaway loop can't exhaust memory. */
export const MAX_NOTES = 100_000;

export interface Note {
  /** When the note starts and how long it lasts, in duration units (C14). */
  readonly start: number;
  readonly duration: number;
  /** MIDI note number, 60 for middle C. */
  readonly pitch: number;
  /** The General MIDI instrument in effect when the note was added. */
  readonly instrument: number;
}

/** Thrown for a word the grammar doesn't accept; the engine reports it as a wrong input. */
export class SequenceError extends Error {
  constructor(readonly token: string) {
    super(`Not part of a note sequence: ${token}`);
  }
}

/** Thrown when a sequence would exceed `MAX_NOTES`. */
export class SequenceFullError extends Error {
  constructor() {
    super(`A sequence holds at most ${MAX_NOTES} notes`);
  }
}

const normal = (word: string): string => word.normalize('NFC').toLowerCase();

/** Reads note names, in a language's own words, back to their keys. */
export function noteNameReader(names: Readonly<Record<string, string>>): (word: string) => NoteKey | undefined {
  const byName = new Map<string, NoteKey>();
  for (const key of NOTE_KEYS) {
    const name = names[key];
    if (name) byName.set(normal(name), key);
  }
  return (word) => byName.get(normal(word));
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const OCTAVE = /^:(\++|-+)$/;
const NOTE = /^(.*?)([+-]*)$/u;

/** The stored sequence, its cursor and the instrument that new notes take. */
export class Sequence {
  private stored: Note[] = [];
  /** Where the next note starts, in duration units. */
  cursor = 0;

  get notes(): readonly Note[] {
    return this.stored;
  }

  /** Where the last note ends, so `play` knows how long to wait. */
  get length(): number {
    let end = 0;
    for (const note of this.stored) end = Math.max(end, note.start + note.duration);
    return end;
  }

  /**
   * Adds the notes of one `sequence` list at the cursor and moves the cursor
   * past them. Nothing is added if any word is wrong.
   */
  add(words: readonly string[], readNote: (word: string) => NoteKey | undefined, instrument: number): void {
    const added: Note[] = [];
    let at = this.cursor;
    let duration = 1;
    let octave = 0;
    for (const word of words) {
      if (NUMBER.test(word)) {
        const value = Number(word);
        if (!Number.isFinite(value) || value <= 0) throw new SequenceError(word);
        duration = value;
        continue;
      }
      const shift = OCTAVE.exec(word);
      if (shift) {
        octave += shift[1]!.length * (shift[1]![0] === '+' ? 1 : -1);
        continue;
      }
      const [, name, accidentals] = NOTE.exec(word)!;
      const key = name ? readNote(name) : undefined;
      if (!key) throw new SequenceError(word);
      let alter = 0;
      for (const sign of accidentals!) alter += sign === '+' ? 1 : -1;
      const pitch = BASE_PITCH + 12 * octave + SEMITONES[key] + alter;
      if (pitch < 0 || pitch > 127) throw new SequenceError(word);
      added.push({ start: at, duration, pitch, instrument });
      at += duration;
    }
    if (this.stored.length + added.length > MAX_NOTES) throw new SequenceFullError();
    this.stored.push(...added);
    this.cursor = at;
  }

  clear(): void {
    this.stored = [];
    this.cursor = 0;
  }
}

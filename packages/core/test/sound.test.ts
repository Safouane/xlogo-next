// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { Note, SoundHost } from '../src/index';
import { session } from './harness';

/** A sound host that records what it is asked to play. */
class FakeSound implements SoundHost {
  played: (readonly Note[])[] = [];
  mp3: string[] = [];
  stops = 0;
  defaultInstrument(): number {
    return 5;
  }
  play(notes: readonly Note[]): void {
    this.played.push([...notes]);
  }
  playMp3(source: string): void {
    this.mp3.push(source);
  }
  stopMp3(): void {
    this.stops++;
  }
}

function withSound(language: 'en' | 'fr' | 'de' = 'en'): { s: ReturnType<typeof session>; sound: FakeSound } {
  const s = session(language);
  const sound = new FakeSound();
  s.host.sound = sound;
  return { s, sound };
}

describe('the sound commands (6.15)', () => {
  it('builds the sequence in the language of the program and plays it', () => {
    const { s, sound } = withSound('fr');
    s.run('seq [0.5 do re :+ mi+] seq [sol] joue');
    expect(sound.played).toHaveLength(1);
    expect(sound.played[0]!.map((note) => [note.start, note.duration, note.pitch, note.instrument])).toEqual([
      [0, 0.5, 60, 5],
      [0.5, 0.5, 62, 5],
      [1, 0.5, 77, 5],
      [1.5, 1, 67, 5],
    ]);
    expect(s.value('indseq')).toBe('2.5');
  });

  it('records the instrument with each note and moves the cursor back for layering', () => {
    const { s, sound } = withSound();
    s.run('setinstrument 40 sequence [doh me soh] setindexsequence 0 sinstr 0 seq [2 doh] play');
    expect(sound.played[0]!.map((note) => [note.start, note.instrument])).toEqual([
      [0, 40],
      [1, 40],
      [2, 40],
      [0, 0],
    ]);
    expect(s.value('instrument')).toBe('0');
    expect(s.value('indexsequence')).toBe('2');
  });

  it('clears the sequence and plays nothing when it is empty', () => {
    const { s, sound } = withSound('de');
    s.run('fol [do re mich] lfol');
    expect(s.value('indfol')).toBe('0');
    s.run('spiele');
    expect(sound.played).toEqual([]);
  });

  it('starts with the instrument from Preferences', () => {
    expect(withSound().s.value('instr')).toBe('5');
  });

  it('rejects wrong notes and instruments', () => {
    const { s } = withSound();
    expect(s.errorOf('seq [doh ut]')).toBe('error.wrongType');
    expect(s.errorOf('seq "doh')).toBe('error.wrongType');
    expect(s.errorOf('seq [doh [ray]]')).toBe('error.wrongType');
    expect(s.errorOf('setinstrument 128')).toBe('error.wrongType');
    expect(s.errorOf('setinstrument -1')).toBe('error.wrongType');
    expect(s.errorOf('setindexsequence -1')).toBe('error.wrongType');
    expect(s.value('indseq')).toBe('0');
  });

  it('plays MP3 files from URLs as given', () => {
    const { s, sound } = withSound();
    s.run('mp3play "https://example.org/song.mp3 mp3stop');
    expect(sound.mp3).toEqual(['https://example.org/song.mp3']);
    expect(sound.stops).toBe(1);
  });

  it('keeps the sequence without a sound host, but cannot play it', () => {
    const s = session();
    s.run('seq [doh ray]');
    expect(s.value('indseq')).toBe('2');
    expect(s.errorOf('play')).toBe('error.notAvailable');
    expect(s.errorOf('mp3stop')).toBe('error.notAvailable');
  });
});

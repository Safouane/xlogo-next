// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AudioEngine, SoundPlayer } from '../src/player';
import type { Note } from '../src/sequence';

type Event = [kind: string, ...values: number[]];

/** An audio engine whose clock follows the fake timers, recording what the synthesiser is told. */
function fakeEngine(): { engine: AudioEngine; events: Event[]; gains: number[] } {
  const events: Event[] = [];
  const gains: number[] = [];
  const started = Date.now();
  const engine: AudioEngine = {
    context: {
      get currentTime() {
        return (Date.now() - started) / 1000;
      },
      resume: () => Promise.resolve(),
    },
    synth: {
      programChange: (channel, program) => void events.push(['program', channel, program]),
      noteOn: (channel, pitch, _velocity, options) => void events.push(['on', channel, pitch, options!.time]),
      noteOff: (channel, pitch, options) => void events.push(['off', channel, pitch, options!.time]),
      stopAll: () => void events.push(['stopAll']),
    },
    output: {
      gain: {
        setValueAtTime: (value: number) => {
          gains.push(value);
          return undefined as never;
        },
        cancelScheduledValues: () => undefined as never,
      },
    },
  };
  return { engine, events, gains };
}

const note = (start: number, pitch: number, instrument = 0, duration = 1): Note => ({ start, duration, pitch, instrument });
const urls = { processor: 'processor.js', soundFont: 'bank.sf3' };

describe('the sound player (6.15)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives each instrument its own channel, skipping the percussion channel, and waits for the end', async () => {
    const { engine, events } = fakeEngine();
    const player = new SoundPlayer(urls, () => Promise.resolve(engine));
    const instruments = Array.from({ length: 11 }, (_, index) => index * 10);
    let done = false;
    const playing = player.play(instruments.map((instrument, index) => note(index * 0.1, 60, instrument, 0.1))).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    const programs = events.filter(([kind]) => kind === 'program').map(([, channel]) => channel);
    expect(programs).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11]);
    // The music lasts 1.1 seconds: play is still waiting before then and done after.
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    await playing;
    expect(done).toBe(true);
    expect(player.scheduled).toBe(11);
  });

  it('hands notes over a second ahead, not all at once', async () => {
    const { engine, events } = fakeEngine();
    const player = new SoundPlayer(urls, () => Promise.resolve(engine));
    const playing = player.play(Array.from({ length: 10 }, (_, index) => note(index, 60 + index)));
    await vi.advanceTimersByTimeAsync(0);
    expect(events.filter(([kind]) => kind === 'on')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(events.filter(([kind]) => kind === 'on').length).toBeGreaterThanOrEqual(6);
    await vi.advanceTimersByTimeAsync(6000);
    await playing;
    const ons = events.filter(([kind]) => kind === 'on');
    expect(ons).toHaveLength(10);
    // Each note starts a second after the one before, and ends just before the next.
    expect(ons[3]![3]! - ons[2]![3]!).toBeCloseTo(1, 6);
    const offs = events.filter(([kind]) => kind === 'off');
    expect(offs[2]![3]!).toBeLessThan(ons[3]![3]!);
  });

  it('STOP ends play at once, mutes, and ends each queued note as it starts', async () => {
    const { engine, events, gains } = fakeEngine();
    const player = new SoundPlayer(urls, () => Promise.resolve(engine));
    let done = false;
    const playing = player.play([note(0, 60), note(0.5, 62), note(0.9, 64), note(30, 65)]).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(100);
    player.stop();
    await vi.advanceTimersByTimeAsync(0);
    await playing;
    expect(done).toBe(true);
    expect(gains.at(-1)).toBe(0);
    expect(events.some(([kind]) => kind === 'stopAll')).toBe(true);
    // The notes at 0.5 and 0.9 were queued: each gets a note-off right after it starts.
    const ons = events.filter(([kind]) => kind === 'on');
    const lastOffs = events.slice(events.findIndex(([kind]) => kind === 'stopAll')).filter(([kind]) => kind === 'off');
    expect(lastOffs.map(([, , pitch]) => pitch)).toEqual([62, 64]);
    for (const [, , pitch, time] of lastOffs) expect(time).toBeCloseTo(ons.find(([, , onPitch]) => onPitch === pitch)![3]! + 0.002, 6);
    // Nothing more is handed over afterwards: the note at 30 seconds never starts.
    await vi.advanceTimersByTimeAsync(40_000);
    expect(events.filter(([kind]) => kind === 'on')).toHaveLength(3);
  });

  it('the next tune starts after the queue of a stopped one has passed', async () => {
    const { engine, events, gains } = fakeEngine();
    const player = new SoundPlayer(urls, () => Promise.resolve(engine));
    void player.play([note(0, 60), note(0.9, 64)]);
    await vi.advanceTimersByTimeAsync(100);
    player.stop();
    await vi.advanceTimersByTimeAsync(0);
    const stoppedAt = engine.context.currentTime;
    const next = player.play([note(0, 67, 0, 0.1)]);
    await vi.advanceTimersByTimeAsync(0);
    const on = events.filter(([kind]) => kind === 'on').at(-1)!;
    expect(on[2]).toBe(67);
    // The queued note was due at about 0.98 s; the new one starts after it.
    expect(on[3]!).toBeGreaterThan(0.98);
    expect(on[3]! - stoppedAt).toBeLessThan(1.2);
    expect(gains.at(-1)).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(2000);
    await next;
  });

  it('loads the engine once, and again after a failure', async () => {
    const { engine } = fakeEngine();
    const create = vi.fn().mockRejectedValueOnce(new Error('no device')).mockResolvedValue(engine);
    const player = new SoundPlayer(urls, create);
    await expect(player.play([note(0, 60, 0, 0.1)])).rejects.toThrow('no device');
    const first = player.play([note(0, 60, 0, 0.1)]);
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    const second = player.play([note(0, 62, 0, 0.1)]);
    await vi.advanceTimersByTimeAsync(1000);
    await second;
    expect(create).toHaveBeenCalledTimes(2);
  });
});

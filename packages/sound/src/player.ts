// SPDX-License-Identifier: Apache-2.0
import type { WorkletSynthesizer } from 'spessasynth_lib';
import { type Note, SECONDS_PER_DURATION } from './sequence';

/**
 * Plays note sequences through the bundled General MIDI SoundFont (6.15,
 * decision S1), and MP3 files. Everything loads on the first note, so
 * programs without sound pay nothing (12.2).
 *
 * Notes are handed to the synthesiser a little ahead of time, a second at a
 * time, rather than all at once: a long sequence then costs little, and STOP
 * leaves at most that second queued. STOP mutes the output and ends each
 * queued note as it starts, so nothing sounds after it.
 */

export interface PlayerUrls {
  /** The synthesiser's audio worklet script. */
  readonly processor: string;
  readonly soundFont: string;
}

const LOOK_AHEAD_S = 1;
const TICK_MS = 250;
/** Time to set up the first notes before they are due. */
const START_DELAY_S = 0.08;
/** A note ends just before the next one at the same pitch starts. */
const GAP_S = 0.004;
const VELOCITY = 100;
/** Loading gives up after this long, so a fault becomes an error rather than a wait without end. */
const LOAD_TIMEOUT_MS = 60_000;
/** MIDI channel 10 (index 9) is for percussion, so instruments use the others. */
const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

/** What the player needs of the audio engine; the tests give it a fake one. */
export interface AudioEngine {
  readonly context: { readonly currentTime: number; resume(): Promise<void> };
  readonly synth: Pick<WorkletSynthesizer, 'programChange' | 'noteOn' | 'noteOff' | 'stopAll'>;
  readonly output: { readonly gain: Pick<AudioParam, 'setValueAtTime' | 'cancelScheduledValues'> };
}
type Loaded = AudioEngine;

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** The synthesiser in an audio worklet, with the SoundFont, behind a volume control. */
async function createWebAudioEngine(urls: PlayerUrls, volume: number): Promise<AudioEngine> {
  const { WorkletSynthesizer } = await import('spessasynth_lib');
  const context = new AudioContext();
  await context.audioWorklet.addModule(urls.processor);
  const response = await fetch(urls.soundFont);
  if (!response.ok) throw new Error(`SoundFont not found: HTTP ${response.status}`);
  const soundFont = await response.arrayBuffer();
  const synth = new WorkletSynthesizer(context);
  const output = new GainNode(context, { gain: volume });
  synth.connect(output);
  output.connect(context.destination);
  await withTimeout(
    (async () => {
      // The buffer moves to the worklet without a copy.
      await synth.soundBankManager.addSoundBank(soundFont, 'main');
      await synth.isReady;
    })(),
    LOAD_TIMEOUT_MS,
    'The SoundFont did not load',
  );
  return { context, synth, output };
}

export class SoundPlayer {
  private loading: Promise<Loaded> | undefined;
  private volume = 0.8;
  /** Each play and each stop starts a new generation; older timers then do nothing. */
  private generation = 0;
  private finishing: (() => void) | undefined;
  /** The output stays silent until this audio time, after STOP. */
  private mutedUntil = 0;
  /** Notes handed to the synthesiser that have not started yet. */
  private queued: { channel: number; pitch: number; on: number }[] = [];
  private mp3: HTMLAudioElement | undefined;
  private mp3Url: string | undefined;
  /** How many notes went to the synthesiser, for the tests. */
  scheduled = 0;

  constructor(
    private readonly urls: PlayerUrls,
    /** Makes the audio engine; by default the Web Audio synthesiser with the SoundFont. */
    private readonly createEngine: (urls: PlayerUrls, volume: number) => Promise<AudioEngine> = createWebAudioEngine,
  ) {}

  /** Whether the synthesiser and SoundFont are loaded, for the memory report. */
  get loaded(): boolean {
    return this.loading !== undefined;
  }

  /** 0 to 100, from Preferences > Sound. */
  setVolume(volume: number): void {
    this.volume = Math.min(100, Math.max(0, volume)) / 100;
    if (this.mp3) this.mp3.volume = this.volume;
    void this.loading?.then(({ context, output }) => {
      if (context.currentTime >= this.mutedUntil) output.gain.setValueAtTime(this.volume, context.currentTime);
    });
  }

  /** Loads the synthesiser and the SoundFont once. */
  private load(): Promise<Loaded> {
    this.loading ??= this.createEngine(this.urls, this.volume);
    this.loading.catch(() => {
      this.loading = undefined;
    });
    return this.loading;
  }

  /** Plays the notes and resolves when the last one ends, or at once on `stop` (decision S2). */
  async play(notes: readonly Note[]): Promise<void> {
    const generation = ++this.generation;
    const { context, synth, output } = await this.load();
    if (generation !== this.generation) return;
    await context.resume();
    if (generation !== this.generation) return;

    // One channel per instrument, in order of first use; beyond 15 instruments channels are shared.
    const channels = new Map<number, number>();
    for (const note of notes) {
      if (channels.has(note.instrument)) continue;
      const channel = MELODIC_CHANNELS[channels.size % MELODIC_CHANNELS.length]!;
      channels.set(note.instrument, channel);
      synth.programChange(channel, note.instrument);
    }

    const start = Math.max(context.currentTime, this.mutedUntil) + START_DELAY_S;
    output.gain.setValueAtTime(this.volume, start - START_DELAY_S / 2);
    const ordered = [...notes].sort((a, b) => a.start - b.start);
    let end = 0;
    for (const note of ordered) end = Math.max(end, note.start + note.duration);
    let next = 0;
    this.queued = [];
    const schedule = (): void => {
      const now = context.currentTime;
      const horizon = now + LOOK_AHEAD_S;
      this.queued = this.queued.filter((note) => note.on > now);
      while (next < ordered.length) {
        const note = ordered[next]!;
        const on = start + note.start * SECONDS_PER_DURATION;
        if (on > horizon) break;
        const off = start + (note.start + note.duration) * SECONDS_PER_DURATION - GAP_S;
        const channel = channels.get(note.instrument)!;
        synth.noteOn(channel, note.pitch, VELOCITY, { time: on });
        synth.noteOff(channel, note.pitch, { time: Math.max(on, off) });
        this.queued.push({ channel, pitch: note.pitch, on });
        this.scheduled++;
        next++;
      }
    };
    schedule();
    await new Promise<void>((resolve) => {
      this.finishing = resolve;
      const timer = setInterval(() => {
        if (generation !== this.generation) {
          clearInterval(timer);
          resolve();
          return;
        }
        schedule();
        if (context.currentTime >= start + end * SECONDS_PER_DURATION) {
          clearInterval(timer);
          resolve();
        }
      }, TICK_MS);
    });
    if (this.finishing) this.finishing = undefined;
  }

  /** STOP: silences the notes and the MP3 at once. */
  stop(): void {
    this.generation++;
    this.finishing?.();
    this.finishing = undefined;
    this.stopMp3();
    const queued = this.queued;
    this.queued = [];
    void this.loading?.then(({ context, synth, output }) => {
      const now = context.currentTime;
      output.gain.cancelScheduledValues(now);
      output.gain.setValueAtTime(0, now);
      synth.stopAll(true);
      // A note already queued still starts, muted, and ends at once.
      let last = now;
      for (const note of queued) {
        if (note.on <= now) continue;
        synth.noteOff(note.channel, note.pitch, { time: note.on + 0.002 });
        last = Math.max(last, note.on);
      }
      this.mutedUntil = last + 0.02;
    });
  }

  /** Starts an MP3 from its bytes and returns once it plays. The program goes on meanwhile. */
  async playMp3(bytes: Uint8Array): Promise<void> {
    this.stopMp3();
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' }));
    const audio = new Audio(url);
    audio.volume = this.volume;
    this.mp3 = audio;
    this.mp3Url = url;
    audio.addEventListener('ended', () => {
      if (this.mp3 === audio) this.stopMp3();
    });
    await audio.play();
  }

  stopMp3(): void {
    this.mp3?.pause();
    this.mp3 = undefined;
    if (this.mp3Url) URL.revokeObjectURL(this.mp3Url);
    this.mp3Url = undefined;
  }
}

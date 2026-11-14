// SPDX-License-Identifier: Apache-2.0
import type { AudioEngine } from './player';

/**
 * A MIDI output device as the player's audio engine (Preferences > Sound,
 * 8.2): notes go to the device with timestamps, volume is each channel's
 * volume controller, and STOP clears what is queued and sends "all notes off".
 * No system-exclusive messages are sent.
 */

/** The part of a Web MIDI output the engine uses. */
export interface MidiPort {
  send(data: number[], timestamp?: number): void;
  clear?(): void;
}

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const PROGRAM = 0xc0;
const CONTROLLER = 0xb0;
const CHANNEL_VOLUME = 7;
const ALL_NOTES_OFF = 123;

export function midiEngine(port: MidiPort, volume: number, now: () => number = () => performance.now()): AudioEngine {
  const used = new Set<number>();
  let level = volume;
  const send = (data: number[], seconds?: number): void => port.send(data, seconds === undefined ? undefined : seconds * 1000);
  const sendVolume = (channel: number): void => send([CONTROLLER | channel, CHANNEL_VOLUME, Math.round(Math.min(1, Math.max(0, level)) * 127)]);
  const gain = {
    setValueAtTime(value: number) {
      level = value;
      for (const channel of used) sendVolume(channel);
      return gain;
    },
    cancelScheduledValues() {
      return gain;
    },
  };
  return {
    context: {
      get currentTime() {
        return now() / 1000;
      },
      resume: () => Promise.resolve(),
    },
    synth: {
      programChange(channel, program) {
        used.add(channel);
        send([PROGRAM | channel, program]);
        sendVolume(channel);
      },
      noteOn(channel, pitch, velocity, options) {
        send([NOTE_ON | channel, pitch, velocity], options?.time);
      },
      noteOff(channel, pitch, options) {
        send([NOTE_OFF | channel, pitch, 0], options?.time);
      },
      stopAll() {
        port.clear?.();
        for (let channel = 0; channel < 16; channel++) send([CONTROLLER | channel, ALL_NOTES_OFF, 0]);
      },
    },
    output: { gain: gain as unknown as AudioEngine['output']['gain'] },
  };
}

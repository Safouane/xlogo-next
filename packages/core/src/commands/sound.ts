// SPDX-License-Identifier: Apache-2.0
import { INSTRUMENT_COUNT, noteNameReader, Sequence, SequenceError, SequenceFullError } from '@xlogo-next/sound/sequence';
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import type { SoundHost } from '../host';
import { wordText, wrongType } from '../values';
import type { Vm } from '../vm';
import { integerInput, listInput, notAvailable, numberInput, wordInput } from './args';
import { relativePath } from './file';

/**
 * The sound commands, prefix `sound` (section 6.15). The engine keeps the
 * sequence, its cursor and the instrument; `play` hands the notes to the host
 * and waits until they end (decision S2).
 */

interface SoundState {
  readonly sequence: Sequence;
  /** Set by `setinstrument`; until then the instrument follows Preferences. */
  instrument: number | undefined;
}

function sound(vm: Vm, name: string): { host: SoundHost; state: SoundState } {
  const host = vm.host.sound;
  if (!host) notAvailable(name);
  return { host, state: stored(vm) };
}

/** The sequence alone, which needs no sound host: `sequence` can be built and inspected anywhere. */
function stored(vm: Vm): SoundState {
  vm.soundState ??= { sequence: new Sequence(), instrument: undefined } satisfies SoundState;
  return vm.soundState as SoundState;
}

const instrumentOf = (vm: Vm): number => stored(vm).instrument ?? vm.host.sound?.defaultInstrument() ?? 0;

const URL_PATTERN = /^https?:\/\//i;

export const soundCommands: readonly Command[] = [
  command('sound', 'sequence', 1, (vm, a, n) => {
    const list = listInput(a, 0, n);
    const words = list.items.map((item) => wordText(item, n));
    const state = stored(vm);
    try {
      state.sequence.add(words, noteNameReader(vm.language.words.notes), instrumentOf(vm));
    } catch (error) {
      if (error instanceof SequenceError) throw wrongType(n, error.token);
      if (error instanceof SequenceFullError) throw new LogoError('error.outOfMemory', n);
      throw error;
    }
  }),
  command('sound', 'play', 0, (vm, _a, n) => {
    const { host, state } = sound(vm, n);
    if (state.sequence.notes.length > 0) host.play(state.sequence.notes);
  }),
  reporter('sound', 'instrument', 0, (vm) => instrumentOf(vm)),
  command('sound', 'setinstrument', 1, (vm, a, n) => {
    const instrument = integerInput(a, 0, n);
    if (instrument < 0 || instrument >= INSTRUMENT_COUNT) throw wrongType(n, a[0]!);
    stored(vm).instrument = instrument;
  }),
  reporter('sound', 'indexsequence', 0, (vm) => stored(vm).sequence.cursor),
  command('sound', 'setindexsequence', 1, (vm, a, n) => {
    const position = numberInput(a, 0, n);
    if (!(position >= 0)) throw wrongType(n, a[0]!);
    stored(vm).sequence.cursor = position;
  }),
  command('sound', 'deletesequence', 0, (vm) => stored(vm).sequence.clear()),
  command('sound', 'mp3play', 1, (vm, a, n) => {
    const { host } = sound(vm, n);
    const source = wordInput(a, 0, n);
    host.playMp3(URL_PATTERN.test(source) ? source : relativePath(vm, source, n));
  }),
  command('sound', 'mp3stop', 0, (vm, _a, n) => sound(vm, n).host.stopMp3()),
];

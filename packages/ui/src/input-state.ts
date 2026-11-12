// SPDX-License-Identifier: Apache-2.0
import { LogoError } from '@xlogo-next/core';

/**
 * Keyboard and mouse for running programs (section 6.16), in memory shared
 * between the interface, which records events, and the engine worker, which
 * reads them. `readchar` and `readmouse` wait with `Atomics.wait`, so a Logo
 * program sees them as ordinary commands, and STOP still ends the wait.
 */
const Slot = { KeySeq: 0, KeyPending: 1, KeyCode: 2, MouseSeq: 3, MouseEvent: 4, MouseUsed: 5 } as const;
const INT_SLOTS = 8;
const BYTES = INT_SLOTS * 4 + 2 * 8;
const WAIT_SLICE_MS = 50;

export class InputState {
  private readonly ints: Int32Array;
  private readonly position: Float64Array;

  constructor(readonly buffer: SharedArrayBuffer) {
    this.ints = new Int32Array(buffer, 0, INT_SLOTS);
    this.position = new Float64Array(buffer, INT_SLOTS * 4, 2);
  }

  static allocate(): InputState {
    return new InputState(new SharedArrayBuffer(BYTES));
  }

  // The interface's side.

  recordKey(code: number): void {
    Atomics.store(this.ints, Slot.KeyCode, code);
    Atomics.store(this.ints, Slot.KeyPending, 1);
    Atomics.add(this.ints, Slot.KeySeq, 1);
    Atomics.notify(this.ints, Slot.KeySeq);
  }

  recordMouse(event: number, x: number, y: number): void {
    this.position[0] = x;
    this.position[1] = y;
    Atomics.store(this.ints, Slot.MouseEvent, event);
    Atomics.store(this.ints, Slot.MouseUsed, 1);
    Atomics.add(this.ints, Slot.MouseSeq, 1);
    Atomics.notify(this.ints, Slot.MouseSeq);
  }

  // The worker's side.

  /** "Since the program began": a new run forgets earlier keys and mouse use. */
  resetForRun(): void {
    Atomics.store(this.ints, Slot.KeyPending, 0);
    Atomics.store(this.ints, Slot.MouseUsed, 0);
  }

  keyPressed(): boolean {
    return Atomics.load(this.ints, Slot.KeyPending) === 1;
  }

  readKey(stopRequested: () => boolean): number {
    for (;;) {
      if (Atomics.compareExchange(this.ints, Slot.KeyPending, 1, 0) === 1) return Atomics.load(this.ints, Slot.KeyCode);
      this.waitForChange(Slot.KeySeq, stopRequested);
    }
  }

  readMouse(stopRequested: () => boolean): number {
    this.waitForChange(Slot.MouseSeq, stopRequested, Atomics.load(this.ints, Slot.MouseSeq));
    return Atomics.load(this.ints, Slot.MouseEvent);
  }

  mousePosition(): readonly [number, number] {
    return [this.position[0]!, this.position[1]!];
  }

  mouseUsed(): boolean {
    return Atomics.load(this.ints, Slot.MouseUsed) === 1;
  }

  private waitForChange(slot: number, stopRequested: () => boolean, from = Atomics.load(this.ints, slot)): void {
    while (Atomics.load(this.ints, slot) === from) {
      Atomics.wait(this.ints, slot, from, WAIT_SLICE_MS);
      if (stopRequested()) throw new LogoError('error.stopped');
    }
  }
}

const NUMPAD_ARROWS: Readonly<Record<string, number>> = { ArrowLeft: -226, ArrowUp: -224, ArrowRight: -227, ArrowDown: -225 };
const NAMED_KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: -37,
  ArrowUp: -38,
  ArrowRight: -39,
  ArrowDown: -40,
  Enter: 10,
  Escape: 27,
  ' ': 32,
  Backspace: 8,
  Tab: 9,
  Delete: 127,
  Shift: -16,
  Control: -17,
  Alt: -18,
  PageUp: -33,
  PageDown: -34,
  End: -35,
  Home: -36,
  Insert: -155,
};

/**
 * The key code of section 6.16: letters 65 to 90 whatever the case, Enter
 * 10, Escape 27, arrows and other named keys negative, other characters their
 * Unicode code. Keys outside the table give undefined.
 */
export function keyCode(event: Pick<KeyboardEvent, 'key' | 'code'>): number | undefined {
  const { key, code } = event;
  if (/^Numpad\d$/.test(code) && key in NUMPAD_ARROWS) return NUMPAD_ARROWS[key];
  if (key in NAMED_KEYS) return NAMED_KEYS[key];
  const function_ = /^F(\d{1,2})$/.exec(key);
  if (function_ && Number(function_[1]) >= 1 && Number(function_[1]) <= 12) return -(111 + Number(function_[1]));
  if ([...key].length === 1) return /[a-z]/i.test(key) ? key.toUpperCase().charCodeAt(0) : key.codePointAt(0);
  return undefined;
}

/** `readmouse`: 0 for a move, then 1 for the left button, 2 for the next, and so on. */
export const mouseEventCode = (event: Pick<PointerEvent, 'type' | 'button'>): number => (event.type === 'pointermove' ? 0 : event.button + 1);

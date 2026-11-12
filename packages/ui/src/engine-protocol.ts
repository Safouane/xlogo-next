// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from '@xlogo-next/locales';
import type { BridgeMessage } from './file-bridge';
import type { HistoryLine } from './history-text';

export type WorkerRequest =
  | {
      type: 'init';
      pixelRatio: number;
      /** The default label font, until the system font list arrives. */
      defaultFont: string;
      language: LanguageCode;
      /** Keyboard and mouse state, shared with the interface (6.16). */
      input: SharedArrayBuffer;
      /** The drawing's share of the window, for `separation`. */
      separation: number;
    }
  | { type: 'run'; id: number; source: string }
  /** The command language changed (section 10.1); programs use it from their next run. */
  | { type: 'language'; language: LanguageCode }
  /** The user moved the splitter. */
  | { type: 'separation'; share: number }
  /** The editor's text: these procedures, or all of them, and the main command (7.2). */
  | { type: 'editorText'; id: number; names?: readonly string[] }
  /** Save and close: defines the procedures of the text, all or none, and sets the main command. */
  | { type: 'define'; id: number; text: string; mainCommand: string }
  /** The editor closed; the options of 7.2 may clear the screen and the variables. */
  | { type: 'editorClosed'; clearScreen: boolean; clearVariables: boolean };

export type WorkerResponse =
  | {
      type: 'ready';
      buffer: SharedArrayBuffer;
      width: number;
      height: number;
      stopBuffer: SharedArrayBuffer;
      display: SharedArrayBuffer;
      fileBridge: SharedArrayBuffer;
    }
  /** `setscreensize` replaced the pixel buffer. */
  | { type: 'surface'; buffer: SharedArrayBuffer; width: number; height: number }
  /** The turtle table outgrew its buffer. */
  | { type: 'display'; buffer: SharedArrayBuffer }
  | { type: 'print'; lines: HistoryLine[] }
  /** `cleartext`. */
  | { type: 'cleartext' }
  /** `setseparation`. */
  | { type: 'separation'; share: number }
  /** `edit` or `editall` from a program. */
  | { type: 'edit'; names?: readonly string[] }
  | { type: 'editorText'; id: number; text: string; mainCommand: string }
  | { type: 'defined'; id: number; ok: boolean; errorKey?: string; detail?: string; procedures: string[] }
  | BridgeMessage
  | {
      type: 'finished';
      id: number;
      outcome: 'done' | 'stopped' | 'error';
      engineMs: number;
      statements: number;
      /** When the engine noticed STOP, in milliseconds since 1970, to split STOP latency. */
      stoppedAt?: number;
      errorKey?: string;
      detail?: string;
      /** The procedure that was running when the error happened. */
      procedure?: string;
      /** The workspace's procedure names after the run, for completion on the command line. */
      procedures: string[];
    };

export type RunResult = Extract<WorkerResponse, { type: 'finished' }>;

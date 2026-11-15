// SPDX-License-Identifier: Apache-2.0
import type { ControlView, Rgb, Scene } from '@xlogo-next/core';
import type { DrawingDefaults } from '@xlogo-next/graphics';
import type { LanguageCode } from '@xlogo-next/locales';
import type { BridgeMessage } from './file-bridge';
import type { HistoryLine } from './history-text';

/** Work the interface asks of the engine between or during runs (sections 8.1 and 9.1). */
export type EngineRequest =
  /** The workspace as a `.lgo` text, with the main command. */
  | { op: 'lgoText' }
  /** Defines a `.lgo` file's procedures and takes its main command. */
  | { op: 'loadLgo'; text: string }
  /** File, New: deletes all procedures and variables, and the main command. */
  | { op: 'newWorkspace' }
  | { op: 'colors' }
  | { op: 'setColor'; which: 'pen' | 'screen'; rgb: Rgb }
  /** Startup files: their procedures become read-only built-in commands. */
  | { op: 'loadLibrary'; texts: string[] }
  | { op: 'procedureList' }
  | { op: 'eraseProcedures'; names: string[] }
  | { op: 'reorderProcedures'; names: string[] };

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
      /** The preferences' drawing defaults (4.3, 8.2) and drawing speed (4.8). */
      defaults: DrawingDefaults;
      speed: number;
    }
  /** Preferences changed: new defaults for the next `resetall`, and the drawing speed. */
  | { type: 'preferences'; defaults: DrawingDefaults; speed: number }
  /** A program, or the action of a clicked on-screen control (6.17): a button's, or a menu item's. */
  | { type: 'run'; id: number; source: string; control?: { id: string; index: number } }
  /** The command language changed (section 10.1); programs use it from their next run. */
  | { type: 'language'; language: LanguageCode }
  /** The user moved the splitter. */
  | { type: 'separation'; share: number }
  /** The editor's text: these procedures, or all of them, and the main command (7.2). */
  | { type: 'editorText'; id: number; names?: readonly string[] }
  /** Save and close: defines the procedures of the text, all or none, and sets the main command. */
  | { type: 'define'; id: number; text: string; mainCommand: string }
  /** The editor closed; the options of 7.2 may clear the screen and the variables. */
  | { type: 'editorClosed'; clearScreen: boolean; clearVariables: boolean }
  | { type: 'request'; id: number; request: EngineRequest };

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
  /** The on-screen controls to show (6.17). */
  | { type: 'controls'; controls: readonly ControlView[] }
  /** `polyview`: the recorded 3D scene (5.4). */
  | { type: 'scene'; scene: Scene }
  /** `edit` or `editall` from a program. */
  | { type: 'edit'; names?: readonly string[] }
  | { type: 'editorText'; id: number; text: string; mainCommand: string }
  | { type: 'defined'; id: number; ok: boolean; errorKey?: string; detail?: string; procedures: string[] }
  | { type: 'reply'; id: number; ok: boolean; value?: unknown; errorKey?: string; detail?: string; procedures: string[]; mainCommand: string }
  /** `bye`. */
  | { type: 'quit' }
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

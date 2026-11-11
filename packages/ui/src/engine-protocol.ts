// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from '@xlogo-next/locales';
import type { BridgeMessage } from './file-bridge';

export type WorkerRequest =
  | {
      type: 'init';
      pixelRatio: number;
      /** The default label font, until the system font list arrives. */
      defaultFont: string;
      language: LanguageCode;
    }
  | { type: 'run'; id: number; source: string }
  /** The command language changed (section 10.1); programs use it from their next run. */
  | { type: 'language'; language: LanguageCode };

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
  | { type: 'print'; lines: string[] }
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
    };

export type RunResult = Extract<WorkerResponse, { type: 'finished' }>;

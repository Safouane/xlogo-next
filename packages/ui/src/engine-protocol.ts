// SPDX-License-Identifier: Apache-2.0
import type { BridgeMessage } from './file-bridge';

export type WorkerRequest = { type: 'init'; pixelRatio: number } | { type: 'run'; id: number; source: string };

export type WorkerResponse =
  | { type: 'ready'; buffer: SharedArrayBuffer; width: number; height: number; fileBridge: SharedArrayBuffer }
  | { type: 'print'; lines: string[] }
  | BridgeMessage
  | {
      type: 'finished';
      id: number;
      outcome: 'done' | 'stopped' | 'error';
      engineMs: number;
      statements: number;
      errorKey?: string;
      detail?: string;
    };

export type RunResult = Extract<WorkerResponse, { type: 'finished' }>;

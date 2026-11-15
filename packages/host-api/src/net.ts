// SPDX-License-Identifier: Apache-2.0

/**
 * The network commands (6.19) ask the main process, which speaks TCP
 * (9.3). The engine worker reaches it through the interface.
 */
export type NetRequest =
  | { readonly op: 'send'; readonly computer: string; readonly data: string }
  | { readonly op: 'execute'; readonly computer: string; readonly procedures: string; readonly instructions: string }
  | { readonly op: 'chat'; readonly computer: string; readonly message: string }
  /** Waits for one exchange on the TCP port; `cancel` stops the wait (STOP). */
  | { readonly op: 'listen' }
  | { readonly op: 'cancel' };

export type ReceivedExchange =
  | { readonly kind: 'execute'; readonly from: string; readonly procedures: string; readonly instructions: string }
  | { readonly kind: 'chat'; readonly from: string; readonly message: string }
  | { readonly kind: 'send'; readonly from: string; readonly data: string };

export type NetReply =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly key: 'error.network' | 'error.networkPort' | 'error.stopped'; readonly detail: string };

const MAX_TEXT = 1024 * 1024;
/** A computer name or IP address: letters, digits, dots, hyphens, colons for IPv6. */
const COMPUTER = /^[A-Za-z0-9.:\-_]{1,253}$/;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT;

/** Checks a request from the interface before the main process acts on it. */
export function isNetRequest(value: unknown): value is NetRequest {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Record<string, unknown>;
  if (request.op === 'listen' || request.op === 'cancel') return true;
  if (typeof request.computer !== 'string' || !COMPUTER.test(request.computer)) return false;
  if (request.op === 'send') return isText(request.data);
  if (request.op === 'chat') return isText(request.message);
  if (request.op === 'execute') return isText(request.procedures) && isText(request.instructions);
  return false;
}

/** A line of the chat window (6.19): a message sent or received. */
export interface ChatLine {
  readonly direction: 'sent' | 'received';
  readonly computer: string;
  readonly message: string;
}

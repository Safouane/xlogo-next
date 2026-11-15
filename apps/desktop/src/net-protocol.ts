// SPDX-License-Identifier: Apache-2.0
import type { ReceivedExchange } from '@xlogo-next/host-api';

/**
 * The network protocol of old XLogo (section 9.3), as UTF-8 text over TCP.
 * The client side was captured from old XLogo and is reproduced byte for
 * byte. The listener side is provisional until item C15 is settled: it
 * answers OK with a CRLF line ending, as a Java `println` on Windows would.
 */

export const ESC = '\x1b';
export const CRLF = '\r\n';
/** Ends the procedures of `executetcp` and the message of `chattcp`. */
export const END_MARK = `*/EOF\\*${ESC}${CRLF}`;
const EXECUTE_START = `executetcp${ESC}\n`;
const CHAT_START = `chattcp${ESC}\n`;
export const OK_LINE = `OK${CRLF}`;

/** `executetcp`, first part: the procedures, with a blank line between them. */
export const executeOpening = (procedures: string): string => `${EXECUTE_START}${procedures}${procedures === '' ? '' : '\n'}${END_MARK}`;
/** `executetcp`, second part, after the listener's OK: the instructions. */
export const executeInstructions = (instructions: string): string => `${instructions} ${CRLF}`;
export const chatMessage = (message: string): string => `${CHAT_START}${message} \n${END_MARK}`;
export const sendData = (data: string): string => `${data} ${CRLF}`;

/** The first line of a text, without its line ending, or undefined until it is complete. */
export function firstLine(text: string): string | undefined {
  const end = text.indexOf('\n');
  return end < 0 ? undefined : text.slice(0, end).replace(/\r$/, '');
}

export type ListenStep =
  /** Waiting for more bytes. */
  | { readonly kind: 'more' }
  /** Send this, then go on reading. */
  | { readonly kind: 'reply'; readonly text: string }
  | { readonly kind: 'done'; readonly exchange: ReceivedExchange; readonly reply?: string };

/**
 * Reads one exchange as the bytes arrive, for `listentcp`. Feed it all the
 * text received so far, and whether the other side has closed; it says
 * what to send and when the exchange is complete.
 */
export class ListenerParser {
  private repliedOk = false;

  constructor(private readonly from: string) {}

  step(text: string, closed: boolean): ListenStep {
    if (text.startsWith(EXECUTE_START)) return this.execute(text, closed);
    if (text.startsWith(CHAT_START)) {
      const end = text.indexOf(END_MARK);
      if (end < 0) return closed ? this.done({ kind: 'chat', from: this.from, message: trimEnding(text.slice(CHAT_START.length)) }) : { kind: 'more' };
      return this.done({ kind: 'chat', from: this.from, message: trimEnding(text.slice(CHAT_START.length, end)) });
    }
    // Wait while the text could still turn out to be one of the two openings.
    if (!closed && (EXECUTE_START.startsWith(text) || CHAT_START.startsWith(text))) return { kind: 'more' };
    const line = firstLine(text) ?? (closed ? text : undefined);
    if (line === undefined) return { kind: 'more' };
    return this.done({ kind: 'send', from: this.from, data: line.replace(/ $/, '') }, OK_LINE);
  }

  private execute(text: string, closed: boolean): ListenStep {
    const end = text.indexOf(END_MARK);
    if (end < 0) return closed ? this.done({ kind: 'execute', from: this.from, procedures: text.slice(EXECUTE_START.length), instructions: '' }) : { kind: 'more' };
    const procedures = text.slice(EXECUTE_START.length, end).replace(/\n$/, '');
    if (!this.repliedOk) {
      this.repliedOk = true;
      return { kind: 'reply', text: OK_LINE };
    }
    const rest = text.slice(end + END_MARK.length);
    const line = firstLine(rest) ?? (closed ? rest : undefined);
    if (line === undefined) return { kind: 'more' };
    return this.done({ kind: 'execute', from: this.from, procedures, instructions: line.replace(/ $/, '') });
  }

  private done(exchange: ReceivedExchange, reply?: string): ListenStep {
    return reply === undefined ? { kind: 'done', exchange } : { kind: 'done', exchange, reply };
  }
}

/** A chat message without the space and line feed the client adds. */
const trimEnding = (text: string): string => text.replace(/ ?\n$/, '');

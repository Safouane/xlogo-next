// SPDX-License-Identifier: Apache-2.0
import { createServer, type Server, Socket } from 'node:net';
import type { NetReply, ReceivedExchange } from '@xlogo-next/host-api';
import { chatMessage, executeInstructions, executeOpening, firstLine, ListenerParser, sendData } from './net-protocol';

/**
 * The network commands' TCP side, in the main process (6.19, 9.3). Each
 * client call connects, speaks one exchange and closes. `listen` waits for
 * one exchange on the port and then stops listening (C15, provisional).
 */

const CONNECT_TIMEOUT_MS = 10_000;
const REPLY_TIMEOUT_MS = 30_000;
/** An exchange that has not finished this long after it began is abandoned. */
const EXCHANGE_TIMEOUT_MS = 60_000;
const MAX_EXCHANGE_BYTES = 4 * 1024 * 1024;

const failure = (detail: string): NetReply => ({ ok: false, key: 'error.network', detail });

/** Connects, writes, and reads up to the first line if asked; rejects with a reason on any fault. */
function exchange(computer: string, port: number, talk: (socket: Socket, readLine: () => Promise<string>) => Promise<string | undefined>): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    let received = '';
    let waiting: ((line: string) => void) | undefined;
    let timer: NodeJS.Timeout | undefined;
    const fail = (error: Error): void => {
      clearTimeout(timer);
      socket.destroy();
      reject(error);
    };
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      received += chunk;
      if (received.length > MAX_EXCHANGE_BYTES) {
        fail(new Error('reply too large'));
        return;
      }
      const line = firstLine(received);
      if (line !== undefined && waiting) {
        const deliver = waiting;
        waiting = undefined;
        deliver(line);
      }
    });
    socket.on('error', fail);
    socket.on('close', () => {
      if (waiting) fail(new Error('closed without a reply'));
    });
    timer = setTimeout(() => fail(new Error('no answer')), CONNECT_TIMEOUT_MS);
    socket.connect(port, computer, () => {
      clearTimeout(timer);
      const readLine = (): Promise<string> =>
        new Promise((lineResolve, lineReject) => {
          const line = firstLine(received);
          if (line !== undefined) {
            received = received.slice(received.indexOf('\n') + 1);
            lineResolve(line);
            return;
          }
          timer = setTimeout(() => lineReject(new Error('no reply')), REPLY_TIMEOUT_MS);
          waiting = (found) => {
            clearTimeout(timer);
            received = received.slice(received.indexOf('\n') + 1);
            lineResolve(found);
          };
        });
      talk(socket, readLine).then(
        (result) => {
          socket.end();
          resolve(result);
        },
        (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))),
      );
    });
  });
}

const write = (socket: Socket, text: string): Promise<void> => new Promise((resolve, reject) => socket.write(text, 'utf8', (error) => (error ? reject(error) : resolve())));

/** `sendtcp`: returns the reply line. */
export async function sendTcp(computer: string, port: number, data: string): Promise<NetReply> {
  try {
    const reply = await exchange(computer, port, async (socket, readLine) => {
      await write(socket, sendData(data));
      return readLine();
    });
    return { ok: true, value: reply ?? '' };
  } catch {
    return failure(computer);
  }
}

/** `executetcp`: the procedures, the listener's OK, then the instructions. */
export async function executeTcp(computer: string, port: number, procedures: string, instructions: string): Promise<NetReply> {
  try {
    await exchange(computer, port, async (socket, readLine) => {
      await write(socket, executeOpening(procedures));
      await readLine();
      await write(socket, executeInstructions(instructions));
      return undefined;
    });
    return { ok: true, value: null };
  } catch {
    return failure(computer);
  }
}

/** `chattcp`. */
export async function chatTcp(computer: string, port: number, message: string): Promise<NetReply> {
  try {
    await exchange(computer, port, async (socket) => {
      await write(socket, chatMessage(message));
      return undefined;
    });
    return { ok: true, value: null };
  } catch {
    return failure(computer);
  }
}

/** One `listentcp` wait at a time; `cancel` ends it. */
export class Listener {
  private server: Server | undefined;
  private activeSocket: Socket | undefined;
  private activeTimer: NodeJS.Timeout | undefined;
  private finish: ((reply: NetReply) => void) | undefined;

  get listening(): boolean {
    return this.server !== undefined;
  }

  /**
   * Waits for one exchange on the port, answers it, and stops listening.
   * It listens on every network interface, unless the tests give `host`.
   */
  listen(port: number, host?: string): Promise<NetReply> {
    this.cancel();
    return new Promise((resolve) => {
      const server = createServer({ allowHalfOpen: true });
      this.server = server;
      let settled = false;
      const settle = (reply: NetReply, destroySocket = false): void => {
        if (settled) return;
        settled = true;
        clearTimeout(this.activeTimer);
        this.activeTimer = undefined;
        if (destroySocket) this.activeSocket?.destroy();
        this.activeSocket = undefined;
        this.finish = undefined;
        if (this.server === server) this.server = undefined;
        server.close();
        resolve(reply);
      };
      this.finish = (reply) => settle(reply, true);
      server.on('error', (error: NodeJS.ErrnoException) =>
        settle({ ok: false, key: error.code === 'EADDRINUSE' ? 'error.networkPort' : 'error.network', detail: String(port) }),
      );
      server.once('connection', (socket) => {
        // One exchange: later callers are turned away while this one is read.
        server.close();
        this.activeSocket = socket;
        const from = (socket.remoteAddress ?? '').replace(/^::ffff:/, '');
        const parser = new ListenerParser(from);
        let text = '';
        let closed = false;
        this.activeTimer = setTimeout(() => {
          settle({ ok: false, key: 'error.network', detail: from }, true);
        }, EXCHANGE_TIMEOUT_MS);
        const advance = (): void => {
          for (;;) {
            const step = parser.step(text, closed);
            if (step.kind === 'more') return;
            if (step.kind === 'reply') {
              socket.write(step.text, 'utf8');
              continue;
            }
            if (step.reply) socket.end(step.reply, 'utf8');
            else socket.end();
            settle({ ok: true, value: step.exchange satisfies ReceivedExchange });
            return;
          }
        };
        socket.setEncoding('utf8');
        socket.on('data', (chunk: string) => {
          text += chunk;
          if (text.length > MAX_EXCHANGE_BYTES) {
            settle({ ok: false, key: 'error.network', detail: from }, true);
            return;
          }
          advance();
        });
        socket.on('end', () => {
          closed = true;
          advance();
        });
        socket.on('error', () => settle({ ok: false, key: 'error.network', detail: from }, true));
      });
      if (host) server.listen(port, host);
      else server.listen(port);
    });
  }

  /** STOP: stops waiting. */
  cancel(): void {
    this.finish?.({ ok: false, key: 'error.stopped', detail: '' });
    this.server?.close();
    this.server = undefined;
  }
}

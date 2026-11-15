// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { chatTcp, executeTcp, Listener, sendTcp } from '../src/net';
import { chatMessage, executeInstructions, executeOpening, ListenerParser, sendData } from '../src/net-protocol';

const ESC = '\x1b';
let port = 41_000 + Math.floor(Math.random() * 2000);
const nextPort = (): number => ++port;

describe('the network protocol (9.3), byte for byte', () => {
  it('writes the client side as captured from old XLogo', () => {
    expect(sendData('hello world')).toBe('hello world \r\n');
    expect(executeOpening('to a\nfd 10\nend\n\nto b\nrt 90\nend')).toBe(`executetcp${ESC}\nto a\nfd 10\nend\n\nto b\nrt 90\nend\n*/EOF\\*${ESC}\r\n`);
    expect(executeOpening('')).toBe(`executetcp${ESC}\n*/EOF\\*${ESC}\r\n`);
    expect(executeInstructions('fd 10')).toBe('fd 10 \r\n');
    expect(chatMessage('Hello')).toBe(`chattcp${ESC}\nHello \n*/EOF\\*${ESC}\r\n`);
  });

  it('reads each exchange as its bytes arrive', () => {
    const send = new ListenerParser('pc2');
    expect(send.step('hello wor', false)).toEqual({ kind: 'more' });
    expect(send.step('hello world \r\n', false)).toEqual({ kind: 'done', exchange: { kind: 'send', from: 'pc2', data: 'hello world' }, reply: 'OK\r\n' });

    const execute = new ListenerParser('pc2');
    const opening = executeOpening('to a\nfd 10\nend');
    // The start of `executetcp` is not mistaken for data.
    expect(execute.step('execu', false)).toEqual({ kind: 'more' });
    expect(execute.step(opening.slice(0, 20), false)).toEqual({ kind: 'more' });
    expect(execute.step(opening, false)).toEqual({ kind: 'reply', text: 'OK\r\n' });
    expect(execute.step(opening, false)).toEqual({ kind: 'more' });
    expect(execute.step(opening + executeInstructions('a'), false)).toEqual({
      kind: 'done',
      exchange: { kind: 'execute', from: 'pc2', procedures: 'to a\nfd 10\nend', instructions: 'a' },
    });

    const chat = new ListenerParser('pc2');
    expect(chat.step(chatMessage('Bonjour à tous'), false)).toEqual({ kind: 'done', exchange: { kind: 'chat', from: 'pc2', message: 'Bonjour à tous' } });
  });
});

describe('the network over loopback', () => {
  const listeners: Listener[] = [];
  afterEach(() => {
    for (const listener of listeners.splice(0)) listener.cancel();
  });
  const listen = (where: number): ReturnType<Listener['listen']> => {
    const listener = new Listener();
    listeners.push(listener);
    return listener.listen(where, '127.0.0.1');
  };
  const ready = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

  it('sendtcp gets OK from a listener, which receives the data', async () => {
    const where = nextPort();
    const heard = listen(where);
    await ready();
    expect(await sendTcp('127.0.0.1', where, 'hello world')).toEqual({ ok: true, value: 'OK' });
    expect(await heard).toEqual({ ok: true, value: { kind: 'send', from: '127.0.0.1', data: 'hello world' } });
  });

  it('executetcp hands over procedures and instructions, waiting for OK between them', async () => {
    const where = nextPort();
    const heard = listen(where);
    await ready();
    expect(await executeTcp('127.0.0.1', where, 'to square\nrepeat 4 [fd 50 rt 90]\nend', 'square')).toEqual({ ok: true, value: null });
    expect(await heard).toEqual({ ok: true, value: { kind: 'execute', from: '127.0.0.1', procedures: 'to square\nrepeat 4 [fd 50 rt 90]\nend', instructions: 'square' } });
  });

  it('chattcp hands over the message', async () => {
    const where = nextPort();
    const heard = listen(where);
    await ready();
    expect(await chatTcp('127.0.0.1', where, 'Salut !')).toEqual({ ok: true, value: null });
    expect(await heard).toEqual({ ok: true, value: { kind: 'chat', from: '127.0.0.1', message: 'Salut !' } });
  });

  it('the client sends exactly the captured bytes', async () => {
    const where = nextPort();
    const received: string[] = [];
    const server = createServer((socket) => {
      let text = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        text += chunk;
        if (text.endsWith(`*/EOF\\*${ESC}\r\n`) && !text.includes('OK sent')) {
          socket.write('OK\r\n');
          text += 'OK sent';
        }
      });
      socket.on('end', () => {
        received.push(text);
        socket.end();
      });
    }).listen(where, '127.0.0.1');
    await ready();
    await executeTcp('127.0.0.1', where, 'to a\nfd 1\nend', 'a');
    await new Promise((resolve) => setTimeout(resolve, 50));
    server.close();
    expect(received).toEqual([`executetcp${ESC}\nto a\nfd 1\nend\n*/EOF\\*${ESC}\r\nOK senta \r\n`]);
  });

  it('reports a computer that does not answer, a port in use, and STOP', async () => {
    expect(await sendTcp('127.0.0.1', nextPort(), 'x')).toEqual({ ok: false, key: 'error.network', detail: '127.0.0.1' });
    const where = nextPort();
    const blocker = createServer().listen(where, '127.0.0.1');
    await ready();
    expect(await listen(where)).toEqual({ ok: false, key: 'error.networkPort', detail: String(where) });
    blocker.close();
    const listener = new Listener();
    const waiting = listener.listen(nextPort(), '127.0.0.1');
    await ready();
    expect(listener.listening).toBe(true);
    listener.cancel();
    expect(await waiting).toEqual({ ok: false, key: 'error.stopped', detail: '' });
    expect(listener.listening).toBe(false);
  });
});

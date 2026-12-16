// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { NetHost, Received } from '../src/index';
import { session } from './harness';

/** A network that records what is sent and hands out the exchanges given to it. */
class FakeNet implements NetHost {
  sent: [string, string][] = [];
  executed: [string, string, string][] = [];
  chats: [string, string][] = [];
  incoming: Received[] = [];
  reply = 'OK';
  send(computer: string, data: string): string {
    this.sent.push([computer, data]);
    return this.reply;
  }
  execute(computer: string, procedures: string, instructions: string): void {
    this.executed.push([computer, procedures, instructions]);
  }
  chat(computer: string, message: string): void {
    this.chats.push([computer, message]);
  }
  listen(): Received {
    return this.incoming.shift()!;
  }
}

function withNet(language: 'en' | 'fr' = 'en'): { s: ReturnType<typeof session>; fake: FakeNet } {
  const s = session(language);
  const fake = new FakeNet();
  s.host.net = fake;
  return { s, fake };
}

describe('the network commands (6.19)', () => {
  it('sendtcp sends a word or a list and returns the reply as a list', () => {
    const { s, fake } = withNet();
    expect(s.value('sendtcp "192.168.1.5 [hello world]')).toBe('[ OK ]');
    s.run('make "r sendtcp "robot "forward');
    expect(fake.sent).toEqual([
      ['192.168.1.5', 'hello world'],
      ['robot', 'forward'],
    ]);
    fake.reply = 'distance 42';
    expect(s.value('sendtcp "robot "measure')).toBe('[ distance 42 ]');
  });

  it('executetcp sends all the procedures and the instructions; chattcp sends the message', () => {
    const { s, fake } = withNet();
    s.run('to square :side\nrepeat 4 [fd :side rt 90]\nend\nto star\nrepeat 5 [fd 100 rt 144]\nend');
    s.run('executetcp "pc2 [square 50 star] chattcp "pc2 [Hello there]');
    const [computer, procedures, instructions] = fake.executed[0]!;
    expect(computer).toBe('pc2');
    expect(procedures).toBe('to square :side\nrepeat 4 [fd :side rt 90]\nend\n\nto star\nrepeat 5 [fd 100 rt 144]\nend');
    expect(instructions).toBe('square 50 star');
    expect(fake.chats).toEqual([['pc2', 'Hello there']]);
  });

  it('listentcp shows received data in the history', () => {
    const { s, fake } = withNet();
    fake.incoming.push({ kind: 'send', from: '192.168.1.7', data: 'hello world' });
    s.run('listentcp');
    expect(s.host.lines).toEqual(['hello world']);
  });

  it('runs received instructions with the received procedures, then restores the listener\'s own (decision N1)', () => {
    const { s, fake } = withNet();
    s.run('to square\nprint "mine\nend\nto caller\nsquare\nend');
    fake.incoming.push({
      kind: 'execute',
      from: '192.168.1.7',
      procedures: 'to square\nprint "theirs\nend\n\nto extra\nprint "extra\nend',
      instructions: 'caller extra',
    });
    s.run('listentcp');
    expect(s.host.lines).toEqual(['theirs', 'extra']);
    s.run('caller');
    expect(s.host.lines.at(-1)).toBe('mine');
    expect(s.errorOf('extra')).toBe('error.unknownName');
  });

  it('restores the listener\'s procedures even when the received instructions fail', () => {
    const { s, fake } = withNet();
    s.run('to square\nprint "mine\nend');
    fake.incoming.push({ kind: 'execute', from: 'pc2', procedures: 'to square\nprint "theirs\nend', instructions: 'square nonsense' });
    expect(s.errorOf('listentcp')).toBe('error.unknownName');
    s.run('square');
    expect(s.host.lines.at(-1)).toBe('mine');
  });

  it('a chat message leaves the history alone, and the commands need a network', () => {
    const { s, fake } = withNet();
    fake.incoming.push({ kind: 'chat', from: 'pc2', message: 'hi' });
    s.run('listentcp');
    expect(s.host.lines).toEqual([]);
    expect(session().errorOf('listentcp')).toBe('error.notAvailable');
  });

  it('works by the French names', () => {
    const { s, fake } = withNet('fr');
    s.run('ecris envoietcp "pc2 [bonjour]');
    expect(fake.sent).toEqual([['pc2', 'bonjour']]);
    expect(s.host.lines).toEqual(['OK']);
  });
});

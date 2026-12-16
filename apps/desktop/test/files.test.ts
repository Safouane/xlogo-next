// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { performFileRequest } from '../src/files';
import { readLimitedBytes, sanitizeFilters } from '../src/program-files';

describe('main-process file requests', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'xlogo-next-files-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('reports the home folder and platform', () => {
    const reply = performFileRequest({ op: 'home' });
    expect(reply).toEqual({ ok: true, value: { home: os.homedir(), platform: process.platform === 'win32' ? 'win32' : 'posix' } });
  });

  it('writes, appends and reads UTF-8 text', () => {
    const file = path.join(folder, 'notes.txt');
    expect(performFileRequest({ op: 'write', path: file, text: 'Ελληνικά \n' }).ok).toBe(true);
    expect(performFileRequest({ op: 'append', path: file, text: 'عربي \n' }).ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('Ελληνικά \nعربي \n');
    expect(performFileRequest({ op: 'read', path: file })).toEqual({ ok: true, value: 'Ελληνικά \nعربي \n' });
  });

  it('reports what a path is, and lists directories', () => {
    mkdirSync(path.join(folder, 'sub'));
    writeFileSync(path.join(folder, 'a.lgo'), '');
    expect(performFileRequest({ op: 'stat', path: folder })).toEqual({ ok: true, value: 'directory' });
    expect(performFileRequest({ op: 'stat', path: path.join(folder, 'a.lgo') })).toEqual({ ok: true, value: 'file' });
    expect(performFileRequest({ op: 'stat', path: path.join(folder, 'none') })).toEqual({ ok: true, value: 'missing' });
    expect(performFileRequest({ op: 'list', path: folder })).toEqual({
      ok: true,
      value: [
        { name: 'a.lgo', directory: false },
        { name: 'sub', directory: true },
      ],
    });
  });

  it('maps failures to the Logo file errors', () => {
    expect(performFileRequest({ op: 'read', path: path.join(folder, 'none.txt') })).toMatchObject({ ok: false, key: 'error.fileNotFound' });
    expect(performFileRequest({ op: 'write', path: path.join(folder, 'no', 'such', 'dir.txt'), text: '' })).toMatchObject({
      ok: false,
      key: 'error.fileNotFound',
    });
    expect(performFileRequest({ op: 'read', path: folder })).toMatchObject({ ok: false, key: 'error.fileAccess' });
  });

  it('refuses relative paths', () => {
    expect(performFileRequest({ op: 'read', path: 'relative.txt' })).toMatchObject({ ok: false, key: 'error.fileAccess' });
  });

  it('keeps json filters for translation exports and caps streamed downloads', async () => {
    expect(sanitizeFilters([{ name: 'JSON', extensions: ['json', 'exe'] }])).toEqual([{ name: 'JSON', extensions: ['json'] }]);
    const small = await readLimitedBytes(new Response('hello'), 10);
    expect(new TextDecoder().decode(small)).toBe('hello');
    const oversized = await readLimitedBytes(new Response('0123456789!'), 10);
    expect(oversized).toBeUndefined();
  });
});

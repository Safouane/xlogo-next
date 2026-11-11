// SPDX-License-Identifier: Apache-2.0
// The laptop link service: key check, job hand-out, file names and results.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const KEY = 'test-key-0123456789';
let dataDir = '';
let server: Server;
let base = '';

const call = (path: string, init: RequestInit = {}, key = KEY) =>
  fetch(`${base}${path}`, { ...init, headers: { 'X-Link-Key': key, ...(init.headers ?? {}) } });

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'xlogo-link-'));
  process.env.XLOGO_LINK_DATA = dataDir;
  const { createLinkServer } = await import('../server.mjs');
  server = createLinkServer({ key: KEY, port: 0 });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function queue(id: string, createdAt: string) {
  writeFileSync(join(dataDir, 'jobs', `${id}.json`), JSON.stringify({ id, type: 'quick', status: 'pending', createdAt }));
}

describe('laptop link service', () => {
  it('refuses requests without the right key', async () => {
    expect((await call('/api/job', {}, '')).status).toBe(401);
    expect((await call('/api/job', {}, 'wrong-key-0123456789')).status).toBe(401);
  });

  it('hands out the oldest pending job once, then nothing', async () => {
    queue('job-b', '2026-11-11T10:00:02.000Z');
    queue('job-a', '2026-11-11T10:00:01.000Z');
    const first = await call('/api/job');
    expect(first.status).toBe(200);
    expect((await first.json()).id).toBe('job-a');
    expect((await (await call('/api/job')).json()).id).toBe('job-b');
    expect((await call('/api/job')).status).toBe(204);
  });

  it('serves only plain file names from the files folder', async () => {
    mkdirSync(join(dataDir, 'files'), { recursive: true });
    writeFileSync(join(dataDir, 'files', 'build.exe'), 'payload');
    expect(await (await call('/api/files/build.exe')).text()).toBe('payload');
    expect((await call('/api/files/..%2Fjobs%2Fjob-a.json')).status).toBe(404);
    expect((await call('/api/files/.hidden')).status).toBe(404);
  });

  it('stores results and records the job outcome', async () => {
    const put = await call('/api/results/job-a/report.json', { method: 'PUT', body: '{"ok":1}' });
    expect(put.status).toBe(200);
    expect(readFileSync(join(dataDir, 'results', 'job-a', 'report.json'), 'utf8')).toBe('{"ok":1}');
    expect((await call('/api/results/job-a/..', { method: 'PUT', body: 'x' })).status).not.toBe(200);
    const done = await call('/api/done/job-a', { method: 'POST', body: JSON.stringify({ ok: true, detail: 'fine' }) });
    expect(done.status).toBe(200);
    const job = JSON.parse(readFileSync(join(dataDir, 'jobs', 'job-a.json'), 'utf8'));
    expect(job).toMatchObject({ status: 'done', outcome: { detail: 'fine' } });
    expect((await call('/api/done/no-such-job', { method: 'POST', body: '{}' })).status).toBe(404);
  });
});

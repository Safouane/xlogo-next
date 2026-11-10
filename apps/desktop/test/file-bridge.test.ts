// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
import { FileBridgeServer } from '../../../packages/ui/src/file-bridge';
import { performFileRequest } from '../src/files';

/**
 * The worker-to-main file bridge end to end: the engine side runs in a real
 * worker thread and blocks on Atomics.wait while this thread answers through
 * the main-process handler. A tiny first buffer forces the resize path.
 */

const folder = mkdtempSync(path.join(os.tmpdir(), 'xlogo-next-bridge-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const workerSource = `
const { parentPort, workerData } = require('node:worker_threads');
const { WorkerFileHost } = require('./bridge.cjs');
const host = new WorkerFileHost(workerData.buffer, (message) => parentPort.postMessage(message), () => false);
const results = {};
try {
  results.home = host.homeDirectory();
  results.absolute = host.isAbsolute(workerData.file);
  results.read = host.readText(workerData.file);
  host.writeText(workerData.output, 'written \\n');
  results.stat = host.stat(workerData.output);
  try { host.readText(workerData.file + '.missing'); } catch (error) { results.missing = error.key; }
} catch (error) {
  results.failure = String(error && error.stack || error);
}
parentPort.postMessage({ type: 'done', results });
`;

function bundleBridge(): string {
  const outfile = path.join(folder, 'bridge.cjs');
  buildSync({
    entryPoints: [path.join(import.meta.dirname, '../../../packages/ui/src/file-bridge.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    logLevel: 'silent',
  });
  const script = path.join(folder, 'worker.cjs');
  writeFileSync(script, workerSource);
  return script;
}

describe('file bridge', () => {
  it('answers blocking requests from the worker, growing the buffer for large replies', async () => {
    const file = path.join(folder, 'big.txt');
    const text = 'Ελληνικά '.repeat(2000);
    writeFileSync(file, text, 'utf8');
    const output = path.join(folder, 'out.txt');
    const buffer = new SharedArrayBuffer(64);
    const server = new FileBridgeServer(buffer, (request) => Promise.resolve(performFileRequest(request)));
    const worker = new Worker(bundleBridge(), { workerData: { buffer, file, output } });
    const results = await new Promise<Record<string, unknown>>((resolve, reject) => {
      worker.on('error', reject);
      worker.on('message', (message: { type: string; results?: Record<string, unknown> }) => {
        if (message.type === 'done') resolve(message.results!);
        else void server.handle(message as Parameters<FileBridgeServer['handle']>[0]);
      });
    });
    await worker.terminate();
    expect(results.failure).toBeUndefined();
    expect(results.home).toBe(os.homedir());
    expect(results.absolute).toBe(true);
    expect(results.read).toBe(text);
    expect(results.stat).toBe('file');
    expect(results.missing).toBe('error.fileNotFound');
  });
});

// SPDX-License-Identifier: Apache-2.0
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileReply, FileRequest, HomeReply } from '@xlogo-next/host-api';

/**
 * The main-process side of the Logo file commands. Requests are checked with
 * `isFileRequest` before they reach here, and every path must be absolute:
 * the engine resolves relative paths against its current directory. Text is
 * read and written as UTF-8 (deliberate change 7).
 */
export function performFileRequest(request: Exclude<FileRequest, { op: 'fetchBytes' }>): FileReply {
  if (request.op === 'home') {
    const reply: HomeReply = { home: os.homedir(), platform: process.platform === 'win32' ? 'win32' : 'posix' };
    return { ok: true, value: reply };
  }
  const target = request.path;
  if (!path.isAbsolute(target)) return { ok: false, key: 'error.fileAccess', detail: target };
  try {
    switch (request.op) {
      case 'stat': {
        try {
          return { ok: true, value: statSync(target).isDirectory() ? 'directory' : 'file' };
        } catch (error) {
          if (isMissing(error)) return { ok: true, value: 'missing' };
          throw error;
        }
      }
      case 'read':
        return { ok: true, value: readFileSync(target, 'utf8') };
      case 'write':
        writeFileSync(target, request.text, 'utf8');
        return { ok: true, value: null };
      case 'append':
        appendFileSync(target, request.text, 'utf8');
        return { ok: true, value: null };
      case 'readBytes':
        return { ok: true, value: new Uint8Array(readFileSync(target)) };
      case 'writeBytes':
        writeFileSync(target, request.bytes);
        return { ok: true, value: null };
      case 'list':
        return {
          ok: true,
          value: readdirSync(target, { withFileTypes: true })
            .map((entry) => ({ name: entry.name, directory: entry.isDirectory() }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        };
    }
  } catch (error) {
    return { ok: false, key: isMissing(error) ? 'error.fileNotFound' : 'error.fileAccess', detail: target };
  }
}

const MAX_FETCH_BYTES = 50 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;

/** Fetches a web address's bytes for `mp3play` (6.15), with a size limit and a timeout. */
export async function fetchBytes(url: string): Promise<FileReply> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' });
    if (!response.ok) return { ok: false, key: response.status === 404 ? 'error.fileNotFound' : 'error.fileAccess', detail: url };
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > MAX_FETCH_BYTES) return { ok: false, key: 'error.fileAccess', detail: url };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_FETCH_BYTES) return { ok: false, key: 'error.fileAccess', detail: url };
    return { ok: true, value: bytes };
  } catch {
    return { ok: false, key: 'error.fileAccess', detail: url };
  }
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

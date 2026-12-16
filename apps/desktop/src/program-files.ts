// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FileFilter, ProgramFile } from '@xlogo-next/host-api';
import { isProgramLocation } from './cli';

/** The file types the interface may offer in dialogs. */
const ALLOWED_EXTENSIONS = new Set(['lgo', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'rtf', 'html', 'htm', 'txt', 'json']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

/** A picture file as a data URL, for the border around the drawing; undefined if it is not a readable picture. */
export function imageDataUrl(file: string): string | undefined {
  const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!type) return undefined;
  try {
    const bytes = readFileSync(file);
    return bytes.length <= MAX_IMAGE_BYTES ? `data:${type};base64,${bytes.toString('base64')}` : undefined;
  } catch {
    return undefined;
  }
}
const MAX_PROGRAM_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

/** Reads a fetch response up to `maxBytes`, aborting early if the stream exceeds the cap. */
export async function readLimitedBytes(response: Response, maxBytes: number): Promise<Uint8Array | undefined> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length <= maxBytes ? bytes : undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/** Keeps only the known file types, with labels of a sensible length. */
export function sanitizeFilters(filters: unknown): Electron.FileFilter[] {
  if (!Array.isArray(filters)) return [];
  return filters.slice(0, 8).flatMap((filter: Partial<FileFilter>) => {
    const extensions = Array.isArray(filter?.extensions) ? filter.extensions.filter((extension) => ALLOWED_EXTENSIONS.has(String(extension))) : [];
    return extensions.length > 0 ? [{ name: String(filter.name ?? '').slice(0, 60), extensions }] : [];
  });
}

/**
 * Reads a program file (9.1): a local `.lgo` path as UTF-8, or a URL fetched
 * as text by the main process, which loads no remote content into windows
 * (12.3). A leading byte-order mark is dropped.
 */
export async function readProgram(location: string): Promise<ProgramFile> {
  if (typeof location !== 'string' || !isProgramLocation(location)) return { ok: false, location: String(location), detail: 'not a .lgo file or URL' };
  try {
    let text: string;
    if (/^https?:\/\//i.test(location)) {
      const response = await fetch(location, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' });
      if (!response.ok) return { ok: false, location, detail: `HTTP ${response.status}` };
      const bytes = await readLimitedBytes(response, MAX_PROGRAM_BYTES);
      if (!bytes) return { ok: false, location, detail: 'too large' };
      text = new TextDecoder('utf-8').decode(bytes);
    } else {
      const bytes = readFileSync(path.resolve(location));
      if (bytes.length > MAX_PROGRAM_BYTES) return { ok: false, location, detail: 'too large' };
      text = bytes.toString('utf8');
    }
    return { ok: true, location, text: text.replace(/^\uFEFF/, '') };
  } catch (error) {
    return { ok: false, location, detail: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Paths the user chose in a save dialog during this session. The interface
 * may write only to these, so a fault in it cannot write elsewhere.
 */
export class ChosenPaths {
  private readonly paths = new Set<string>();

  add(chosen: string): void {
    this.paths.add(path.resolve(chosen));
  }

  write(target: unknown, data: unknown): boolean {
    if (typeof target !== 'string' || !this.paths.has(path.resolve(target))) return false;
    if (typeof data === 'string') writeFileSync(target, data, 'utf8');
    else if (data instanceof Uint8Array) writeFileSync(target, data);
    else return false;
    return true;
  }
}

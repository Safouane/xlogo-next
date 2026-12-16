// SPDX-License-Identifier: Apache-2.0
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { protocol } from 'electron';

export const APP_ORIGIN = 'app://bundle';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.sf3': 'application/octet-stream',
};

/**
 * COOP and COEP make the page cross-origin isolated, which SharedArrayBuffer
 * requires. 'wasm-unsafe-eval' lets WebAssembly compile, which the SoundFont's
 * Vorbis decoder needs (6.15); JavaScript `eval` stays forbidden.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

/** Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

/** Resolves a request path inside the bundle, or undefined if it tries to leave it. */
export function resolveBundlePath(root: string, requestUrl: string): string | undefined {
  let url: URL;
  let relative: string;
  try {
    url = new URL(requestUrl);
    if (url.host !== 'bundle') return undefined;
    relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return undefined;
  }
  const target = path.resolve(root, relative);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix) ? target : undefined;
}

export function handleAppScheme(root: string): void {
  protocol.handle('app', async (request) => {
    const target = resolveBundlePath(root, request.url);
    if (!target) return new Response('Not found', { status: 404 });
    try {
      const found = await stat(target);
      if (!found.isFile()) return new Response('Not found', { status: 404 });
      const contentType = CONTENT_TYPES[path.extname(target)] ?? 'application/octet-stream';
      // Streamed, so a large file such as the SoundFont is never held whole in the main process.
      const body = Readable.toWeb(createReadStream(target)) as ReadableStream<Uint8Array>;
      return new Response(body, { headers: { 'Content-Type': contentType, 'Content-Length': String(found.size), ...SECURITY_HEADERS } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { protocol } from 'electron';

export const APP_ORIGIN = 'app://bundle';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** COOP and COEP make the page cross-origin isolated, which SharedArrayBuffer requires. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

/** Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

/** Resolves a request path inside the bundle, or undefined if it tries to leave it. */
export function resolveBundlePath(root: string, requestUrl: string): string | undefined {
  const url = new URL(requestUrl);
  if (url.host !== 'bundle') return undefined;
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const target = path.resolve(root, relative);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix) ? target : undefined;
}

export function handleAppScheme(root: string): void {
  protocol.handle('app', async (request) => {
    const target = resolveBundlePath(root, request.url);
    if (!target) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(target);
      const contentType = CONTENT_TYPES[path.extname(target)] ?? 'application/octet-stream';
      return new Response(body, { headers: { 'Content-Type': contentType, ...SECURITY_HEADERS } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

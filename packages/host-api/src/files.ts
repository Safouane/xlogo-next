// SPDX-License-Identifier: Apache-2.0

/**
 * File access for the Logo file commands (specification section 6.14). The
 * engine worker asks the interface, which asks the main process. Every path
 * that crosses this interface is absolute: the engine resolves relative
 * paths itself with the rules below.
 */
export type FileRequest =
  | { readonly op: 'home' }
  | { readonly op: 'stat'; readonly path: string }
  | { readonly op: 'read'; readonly path: string }
  | { readonly op: 'write'; readonly path: string; readonly text: string }
  | { readonly op: 'append'; readonly path: string; readonly text: string }
  | { readonly op: 'list'; readonly path: string }
  /** For images: the file's bytes, and writing bytes. */
  | { readonly op: 'readBytes'; readonly path: string }
  | { readonly op: 'writeBytes'; readonly path: string; readonly bytes: Uint8Array }
  /** `mp3play` with a web address (6.15): the main process fetches it, as it does `.lgo` URLs (12.3). */
  | { readonly op: 'fetchBytes'; readonly url: string };

export interface HomeReply {
  readonly home: string;
  readonly platform: PathPlatform;
}

export type FileReply =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly key: 'error.fileNotFound' | 'error.fileAccess'; readonly detail: string };

export type PathPlatform = 'win32' | 'posix';

/** Absolute-path test and joining, for Windows or POSIX paths, without Node. */
export interface PathRules {
  isAbsolute(path: string): boolean;
  resolve(directory: string, relative: string): string;
}

const WINDOWS_ROOT = /^(?:[a-zA-Z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?|[\\/])/;

export function pathRules(platform: PathPlatform): PathRules {
  if (platform === 'posix') {
    return {
      isAbsolute: (path) => path.startsWith('/'),
      resolve: (directory, relative) => `/${joinSegments(directory.split('/'), relative.split('/')).join('/')}`,
    };
  }
  return {
    isAbsolute: (path) => WINDOWS_ROOT.test(path),
    resolve: (directory, relative) => {
      const root = WINDOWS_ROOT.exec(directory)?.[0] ?? '';
      const rootText = root.replace(/\//g, '\\');
      const segments = joinSegments(directory.slice(root.length).split(/[\\/]/), relative.split(/[\\/]/));
      return `${rootText.endsWith('\\') ? rootText : `${rootText}\\`}${segments.join('\\')}`;
    },
  };
}

function joinSegments(base: readonly string[], relative: readonly string[]): string[] {
  const parts = base.filter((part) => part !== '' && part !== '.');
  for (const part of relative) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts;
}

/** Checks a request that arrived over IPC before acting on it. */
export function isFileRequest(value: unknown): value is FileRequest {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Record<string, unknown>;
  if (request.op === 'home') return true;
  if (request.op === 'fetchBytes') return typeof request.url === 'string' && /^https?:\/\/[^\s]+$/i.test(request.url) && request.url.length < 4000;
  if (typeof request.path !== 'string' || request.path === '' || request.path.includes('\0')) return false;
  if (request.op === 'write' || request.op === 'append') return typeof request.text === 'string';
  if (request.op === 'writeBytes') return request.bytes instanceof Uint8Array;
  return request.op === 'stat' || request.op === 'read' || request.op === 'list' || request.op === 'readBytes';
}

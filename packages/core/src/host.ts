// SPDX-License-Identifier: Apache-2.0

/** What the milestone-1 turtle commands do to the drawing. The 2D phase widens this. */
export interface TurtleHost {
  forward(distance: number): void;
  right(degrees: number): void;
  home(): void;
  clearScreen(): void;
  wash(): void;
  setPenDown(down: boolean): void;
  setPenColor(r: number, g: number, b: number): void;
  setTurtleVisible(visible: boolean): void;
  setAnimation(on: boolean): void;
  repaint(): void;
}

export type PathKind = 'file' | 'directory' | 'missing';

export interface DirectoryEntry {
  readonly name: string;
  readonly directory: boolean;
}

/**
 * Synchronous file access for the language's file commands. Implementations
 * throw `LogoError` with `error.fileNotFound` or `error.fileAccess`. Paths
 * reaching these methods are absolute; the engine resolves relative ones.
 */
export interface FileHost {
  homeDirectory(): string;
  isAbsolute(path: string): boolean;
  /** Joins a relative path onto an absolute directory, resolving `.` and `..`. */
  resolve(directory: string, relative: string): string;
  stat(path: string): PathKind;
  readText(path: string): string;
  /** Replaces the file's contents, as UTF-8. */
  writeText(path: string, text: string): void;
  appendText(path: string, text: string): void;
  list(directory: string): readonly DirectoryEntry[];
}

/** Everything the engine needs from outside. */
export interface EngineHost extends TurtleHost {
  /** Shows a line in the history. */
  print(text: string): void;
  /** Shows text in the history without ending the line. */
  write(text: string): void;
  /** Blocks for the given number of milliseconds, or until STOP. */
  sleep(milliseconds: number): void;
  /** A random number from 0 up to, but not including, 1. */
  random(): number;
  /** Wall-clock time, in milliseconds since 1970, for `date` and `time`. */
  now(): number;
  /** Milliseconds since the application started, for `pasttime`. */
  uptime(): number;
  readonly files?: FileHost;
}

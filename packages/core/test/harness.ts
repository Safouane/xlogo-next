// SPDX-License-Identifier: Apache-2.0
import { languageFor, type LanguageCode } from '../../locales/src/index';
import {
  coreCommands,
  type DirectoryEntry,
  type EngineHost,
  type ErrorKey,
  type FileHost,
  formatValue,
  LogoError,
  type PathKind,
  Vm,
} from '../src/index';

/** A file system in memory, with POSIX paths, for the file commands. */
export class MemoryFiles implements FileHost {
  readonly files = new Map<string, string>();
  readonly directories = new Set<string>(['/', '/home', '/home/pupil']);

  homeDirectory(): string {
    return '/home/pupil';
  }

  isAbsolute(path: string): boolean {
    return path.startsWith('/');
  }

  resolve(directory: string, relative: string): string {
    const parts = directory.split('/').filter(Boolean);
    for (const part of relative.split('/')) {
      if (part === '..') parts.pop();
      else if (part !== '.' && part !== '') parts.push(part);
    }
    return `/${parts.join('/')}`;
  }

  stat(path: string): PathKind {
    if (this.directories.has(path)) return 'directory';
    return this.files.has(path) ? 'file' : 'missing';
  }

  readText(path: string): string {
    const text = this.files.get(path);
    if (text === undefined) throw new LogoError('error.fileNotFound', path);
    return text;
  }

  writeText(path: string, text: string): void {
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    if (!this.directories.has(parent)) throw new LogoError('error.fileNotFound', path);
    this.files.set(path, text);
  }

  appendText(path: string, text: string): void {
    this.writeText(path, (this.files.get(path) ?? '') + text);
  }

  list(directory: string): readonly DirectoryEntry[] {
    const prefix = directory === '/' ? '/' : `${directory}/`;
    const direct = (path: string): boolean => path.startsWith(prefix) && !path.slice(prefix.length).includes('/');
    return [
      ...[...this.directories].filter((path) => path !== directory && direct(path)).map((path) => ({ name: path.slice(prefix.length), directory: true })),
      ...[...this.files.keys()].filter(direct).map((path) => ({ name: path.slice(prefix.length), directory: false })),
    ].sort((a, b) => a.name.localeCompare(b.name));
  }
}

export class TestHost implements EngineHost {
  /** Everything shown in the history, with print adding a line break. */
  history = '';
  readonly moves: string[] = [];
  readonly sleeps: number[] = [];
  clock = Date.UTC(2026, 10, 10, 14, 30, 5);
  started = 0;
  randomValue = 0;
  readonly files = new MemoryFiles();

  get lines(): string[] {
    return this.history.split('\n').slice(0, -1);
  }

  forward(distance: number): void {
    this.moves.push(`fd ${distance}`);
  }
  right(degrees: number): void {
    this.moves.push(`rt ${degrees}`);
  }
  home(): void {}
  clearScreen(): void {}
  wash(): void {}
  setPenDown(): void {}
  setPenColor(): void {}
  setTurtleVisible(): void {}
  setAnimation(): void {}
  repaint(): void {}
  print(text: string): void {
    this.history += `${text}\n`;
  }
  write(text: string): void {
    this.history += text;
  }
  sleep(milliseconds: number): void {
    this.sleeps.push(milliseconds);
    this.clock += milliseconds;
  }
  random(): number {
    return this.randomValue;
  }
  now(): number {
    return this.clock;
  }
  uptime(): number {
    return this.clock - this.started;
  }
}

export interface Session {
  readonly vm: Vm;
  readonly host: TestHost;
  /** Runs a program to the end. Throws `LogoError` on a Logo error. */
  run(source: string): Session;
  /** Runs a program and returns the key of the error it raises, or undefined. */
  errorOf(source: string): ErrorKey | undefined;
  /** Evaluates an expression as `make "r <expr>` and returns `:r` as it appears inside a list. */
  value(expression: string): string;
}

export function session(language: LanguageCode = 'en', options: { recursionLimit?: number } = {}): Session {
  const host = new TestHost();
  host.started = host.clock;
  const vm = new Vm(host, coreCommands, languageFor(language), options);
  const self: Session = {
    vm,
    host,
    run(source) {
      vm.load(source);
      while (vm.runSlice(10_000) === 'running');
      return self;
    },
    errorOf(source) {
      try {
        self.run(source);
        return undefined;
      } catch (error) {
        if (error instanceof LogoError) return error.key;
        throw error;
      }
    },
    value(expression) {
      const make = vm.language.names.globalmake![0]!;
      self.run(`${make} "r ${expression}`);
      return formatValue(vm.variable('r'));
    },
  };
  return self;
}

/** Runs a program in a fresh English session and returns its history lines. */
export const printed = (source: string, language: LanguageCode = 'en'): string[] => session(language).run(source).host.lines;

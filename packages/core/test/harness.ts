// SPDX-License-Identifier: Apache-2.0
import { Drawing, type DrawingOptions, MemorySurface } from '../../graphics/src/index';
import { languageFor, type LanguageCode } from '../../locales/src/all';
import {
  coreCommands,
  type DirectoryEntry,
  type EngineHost,
  type ErrorKey,
  type FileHost,
  formatValue,
  type InterfaceHost,
  type Scene,
  LogoError,
  type PathKind,
  type RgbaImage,
  type NetHost,
  type SoundHost,
  Vm,
} from '../src/index';

/** A file system in memory, with POSIX paths, for the file commands. */
export class MemoryFiles implements FileHost {
  readonly files = new Map<string, string>();
  /** Images by path, as if decoded; `writeImage` records the format too. */
  readonly images = new Map<string, { image: RgbaImage; format: 'png' | 'jpeg' }>();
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

  readImage(path: string): RgbaImage {
    const found = this.images.get(path);
    if (!found) throw new LogoError('error.fileNotFound', path);
    return found.image;
  }

  writeImage(path: string, image: RgbaImage, format: 'png' | 'jpeg'): void {
    this.images.set(path, { image, format });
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

/**
 * A host whose drawing is a real `Drawing` in memory, 1000 by 1000 at ratio 1,
 * which also records each `forward` and `right` for the evaluator tests.
 */
export class TestHost extends Drawing implements EngineHost {
  /** Everything shown in the history, with print adding a line break. */
  history = '';
  readonly moves: string[] = [];
  readonly sleeps: number[] = [];
  clock = Date.UTC(2026, 10, 10, 14, 30, 5);
  started = 0;
  randomValue = 0;
  readonly files = new MemoryFiles();
  /** No interface unless a test gives one, as on a host without a window. */
  ui: InterfaceHost | undefined = undefined;
  sound: SoundHost | undefined = undefined;
  net: NetHost | undefined = undefined;
  /** The pixels, for checking what was drawn. */
  readonly memory: MemorySurface;

  constructor(options: DrawingOptions = {}) {
    const memory = new MemorySurface(1000, 1000);
    super(memory, { fonts: ['Arial', 'Segoe UI', 'Times New Roman'], defaultFont: 'Segoe UI', ...options });
    this.memory = memory;
  }

  /** The colour of the pixel at drawing coordinates, read straight from memory. */
  pixelAt(x: number, y: number): readonly [number, number, number] {
    const { pixels, width } = this.memory.raster;
    const value = pixels[Math.round(500 - y) * width + Math.round(x + 500)]!;
    return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255];
  }

  get lines(): string[] {
    return this.history.split('\n').slice(0, -1);
  }

  /** The last scene `polyview` showed. */
  shownScene: Scene | undefined;

  showScene(scene: Scene): void {
    this.shownScene = scene;
  }

  override forward(distance: number): void {
    this.moves.push(`fd ${distance}`);
    super.forward(distance);
  }

  override right(degrees: number): void {
    this.moves.push(`rt ${degrees}`);
    super.right(degrees);
  }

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

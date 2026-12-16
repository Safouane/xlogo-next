// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import type { FileHost } from '../host';
import { readListContents, splitDefinitions } from '../reader';
import { formatForPrint, LogoList, toNumber, wrongType } from '../values';
import type { Vm } from '../vm';
import type { Procedure } from '../workspace';
import { integerInput, listInput, namesInput, notAvailable, wordInput } from './args';

/**
 * The language parts of files, prefix `file` (section 6.14), and the `.lgo`
 * format of section 9.1. Relative paths start from the current directory,
 * which begins at the user's home folder. Files are written as UTF-8.
 */

interface Flow {
  readonly path: string;
  /** The file's text when the flow was opened, for reading. */
  readonly text: string;
  position: number;
  /** Lines from `writelineflow`, which replace the file on close. */
  written: string[] | undefined;
  /** Lines from `appendlineflow`, added at the end on close. */
  readonly appended: string[];
}

interface FileState {
  directory: string;
  readonly flows: Map<number, Flow>;
}

function files(vm: Vm, name: string): { host: FileHost; state: FileState } {
  const host = vm.host.files;
  if (!host) notAvailable(name);
  vm.fileState ??= { directory: host.homeDirectory(), flows: new Map() } satisfies FileState;
  return { host, state: vm.fileState as FileState };
}

/** A path that must be relative, resolved against the current directory. */
export function relativePath(vm: Vm, path: string, name: string): string {
  const { host, state } = files(vm, name);
  if (host.isAbsolute(path)) throw new LogoError('error.badPath', path);
  return host.resolve(state.directory, path);
}

/** A path that may be absolute or relative. */
function anyPath(vm: Vm, path: string, name: string): string {
  const { host, state } = files(vm, name);
  return host.isAbsolute(path) ? path : host.resolve(state.directory, path);
}

const withExtension = (path: string): string => (/\.[^\\/.]+$/.test(path) ? path : `${path}.lgo`);

/** Text of a `.lgo` file: an optional main-command line, then the procedures. */
export function lgoText(vm: Vm, procedures: readonly Procedure[]): string {
  const { words } = vm.language;
  const parts = procedures.map((procedure) => procedure.source(words.to, words.end));
  if (vm.mainCommand) parts.unshift(`# ${words.mainCommandLabel} ${vm.mainCommand}`);
  return `${parts.join('\n\n')}\n`;
}

/** Defines the procedures of a `.lgo` text and reads its main command. */
export function loadLgo(vm: Vm, text: string): void {
  const { words } = vm.language;
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0]!.trim();
  if (firstLine.startsWith('#')) {
    const comment = firstLine.slice(1).trim();
    if (comment.toLowerCase().startsWith(words.mainCommandLabel.toLowerCase())) {
      vm.mainCommand = comment.slice(words.mainCommandLabel.length).trim();
    }
  }
  const split = splitDefinitions(clean, words.to, words.end);
  for (const definition of split.definitions) vm.defineProcedure(definition);
}

function save(vm: Vm, path: string, procedures: readonly Procedure[], name: string): void {
  const target = relativePath(vm, withExtension(path), name);
  files(vm, name).host.writeText(target, lgoText(vm, procedures));
}

function flow(vm: Vm, id: number, name: string): Flow {
  const found = files(vm, name).state.flows.get(id);
  if (!found) throw new LogoError('error.fileAccess', `${name}: ${id}`);
  return found;
}

/** A line as `writelineflow` writes it: the list without brackets, then a space. */
const flowLine = (list: LogoList): string => `${formatForPrint(list)} \n`;

export const fileCommands: readonly Command[] = [
  command('file', 'setdirectory', 1, (vm, a, n) => {
    const { host, state } = files(vm, n);
    const path = wordInput(a, 0, n);
    if (!host.isAbsolute(path)) throw new LogoError('error.badPath', path);
    if (host.stat(path) !== 'directory') throw new LogoError('error.fileNotFound', path);
    state.directory = path;
  }),
  command('file', 'changedirectory', 1, (vm, a, n) => {
    const { host, state } = files(vm, n);
    const path = relativePath(vm, wordInput(a, 0, n), n);
    if (host.stat(path) !== 'directory') throw new LogoError('error.fileNotFound', path);
    state.directory = path;
  }),
  reporter('file', 'directory', 0, (vm, _a, n) => files(vm, n).state.directory),
  command('file', 'files', 0, (vm, _a, n) => {
    const { host, state } = files(vm, n);
    const entries = host.list(state.directory).map((entry) => (entry.directory ? `${entry.name}/` : entry.name));
    vm.host.print(entries.join(' '));
  }),
  command('file', 'save', 2, (vm, a, n) => {
    const procedures = namesInput(a, 1, n).map((procedureName) => {
      const found = vm.workspace.procedures.get(procedureName.toLowerCase());
      if (!found) throw new LogoError('error.unknownName', procedureName);
      return found;
    });
    save(vm, wordInput(a, 0, n), procedures, n);
  }),
  command('file', 'saved', 1, (vm, a, n) => save(vm, wordInput(a, 0, n), [...vm.workspace.procedures.values()], n)),
  command('file', 'load', 1, (vm, a, n) => {
    const target = relativePath(vm, wordInput(a, 0, n), n);
    const { host } = files(vm, n);
    const path = host.stat(target) === 'missing' && host.stat(withExtension(target)) === 'file' ? withExtension(target) : target;
    loadLgo(vm, host.readText(path));
  }),
  // Images (6.14), drawn and captured by the graphics host.
  command('file', 'loadimage', 1, (vm, a, n) => {
    const value = a[0]!;
    const path = value instanceof LogoList ? formatForPrint(value) : wordInput(a, 0, n);
    const target = relativePath(vm, path, n);
    vm.host.drawImage(files(vm, n).host.readImage(target));
  }),
  command('file', 'saveimage', 2, (vm, a, n) => {
    const area = listInput(a, 1, n);
    let region: readonly [number, number, number, number] | undefined;
    if (area.items.length === 4) {
      const [xmin, ymin, xmax, ymax] = area.items.map((item) => toNumber(item, n));
      region = [xmin!, ymin!, xmax!, ymax!];
    } else if (area.items.length !== 0) {
      throw wrongType(n, area);
    }
    const path = wordInput(a, 0, n);
    const extension = /\.([^\\/.]+)$/.exec(path)?.[1]?.toLowerCase();
    const format = extension === 'jpg' || extension === 'jpeg' ? 'jpeg' : 'png';
    const target = relativePath(vm, extension === undefined ? `${path}.png` : path, n);
    files(vm, n).host.writeImage(target, vm.host.capture(region), format);
  }),
  command('file', 'openflow', 2, (vm, a, n) => {
    const { host, state } = files(vm, n);
    const id = integerInput(a, 0, n);
    const path = anyPath(vm, wordInput(a, 1, n), n);
    if (state.flows.has(id)) throw new LogoError('error.fileAccess', `${n}: ${id}`);
    const kind = host.stat(path);
    if (kind === 'directory') throw new LogoError('error.fileAccess', path);
    const text = kind === 'file' ? host.readText(path).replace(/^﻿/, '') : '';
    state.flows.set(id, { path, text, position: 0, written: undefined, appended: [] });
  }),
  reporter('file', 'listflow', 0, (vm, _a, n) => {
    const { state } = files(vm, n);
    return new LogoList([...state.flows].map(([id, open]) => new LogoList([id, open.path])));
  }),
  reporter('file', 'readlineflow', 1, (vm, a, n) => {
    const open = flow(vm, integerInput(a, 0, n), n);
    if (open.position >= open.text.length) return LogoList.empty;
    let end = open.text.indexOf('\n', open.position);
    if (end < 0) end = open.text.length;
    const line = open.text.slice(open.position, end).replace(/\r$/, '');
    open.position = end + 1;
    return readListContents(line);
  }),
  reporter('file', 'readcharflow', 1, (vm, a, n) => {
    const open = flow(vm, integerInput(a, 0, n), n);
    if (open.position >= open.text.length) return -1;
    const code = open.text.codePointAt(open.position)!;
    open.position += code > 0xffff ? 2 : 1;
    return code;
  }),
  command('file', 'writelineflow', 2, (vm, a, n) => {
    const open = flow(vm, integerInput(a, 0, n), n);
    (open.written ??= []).push(flowLine(listInput(a, 1, n)));
  }),
  command('file', 'appendlineflow', 2, (vm, a, n) => {
    flow(vm, integerInput(a, 0, n), n).appended.push(flowLine(listInput(a, 1, n)));
  }),
  reporter('file', 'endflow?', 1, (vm, a, n) => {
    const open = flow(vm, integerInput(a, 0, n), n);
    return vm.bool(open.position >= open.text.length);
  }),
  command('file', 'closeflow', 1, (vm, a, n) => {
    const id = integerInput(a, 0, n);
    const open = flow(vm, id, n);
    const { host, state } = files(vm, n);
    state.flows.delete(id);
    if (open.written) host.writeText(open.path, open.written.join(''));
    if (open.appended.length > 0) host.appendText(open.path, open.appended.join(''));
  }),
];

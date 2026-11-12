// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import { type InputSpec, optionalInput, stripColon } from '../reader';
import { formatForPrint, listSource, LogoList, type Value, wordText, wrongType } from '../values';
import type { Vm } from '../vm';
import { listInput, namesInput, notAvailable, wordInput } from './args';

/** Workspace, prefix `workspace` (section 6.12), and history text from `ui` (section 6.6). */

function procedureNamed(vm: Vm, name: string): NonNullable<ReturnType<Vm['workspace']['procedures']['get']>> {
  const procedure = vm.workspace.procedures.get(name.toLowerCase());
  if (!procedure) throw new LogoError('error.unknownName', name);
  return procedure;
}

/** `define "name [[a b [c 10]] [line] [line]]`. */
function define(vm: Vm, name: string, structure: LogoList, commandName: string): void {
  const [header, ...body] = structure.items;
  if (!(header instanceof LogoList)) throw wrongType(commandName, structure);
  const inputs: InputSpec[] = header.items.map((input) =>
    input instanceof LogoList
      ? optionalInput(input, commandName)
      : { name: stripColon(wordText(input, commandName)).toLowerCase(), defaultValue: undefined },
  );
  const lines = body.map((line) => (line instanceof LogoList ? listSource(line) : wordText(line, commandName)));
  vm.defineProcedure({ name, inputs, lines });
}

function propertyList(vm: Vm, args: readonly Value[], name: string, create: boolean): Map<string, Value> | undefined {
  const key = wordInput(args, 0, name).toLowerCase();
  let list = vm.workspace.propertyLists.get(key);
  if (!list && create) {
    list = new Map();
    vm.workspace.propertyLists.set(key, list);
  }
  return list;
}

const namesOf = (keys: Iterable<string>): LogoList => new LogoList([...keys]);

export const workspaceCommands: readonly Command[] = [
  command('workspace', 'globalmake', 2, (vm, a, n) => vm.make(wordInput(a, 0, n), a[1]!)),
  command('workspace', 'local', 1, (vm, a, n) => {
    for (const name of namesInput(a, 0, n)) vm.makeLocal(name, null);
  }),
  command('workspace', 'localmake', 2, (vm, a, n) => vm.makeLocal(wordInput(a, 0, n), a[1]!)),
  reporter('workspace', 'thing', 1, (vm, a, n) => vm.variable(wordInput(a, 0, n).toLowerCase())),
  command('workspace', 'define', 2, (vm, a, n) => define(vm, wordInput(a, 0, n), listInput(a, 1, n), n)),
  reporter('workspace', 'text', 1, (vm, a, n) => procedureNamed(vm, wordInput(a, 0, n)).text()),
  command('workspace', 'eraseprocedure', 1, (vm, a, n) => {
    for (const name of namesInput(a, 0, n)) vm.workspace.eraseProcedure(name);
  }),
  command('workspace', 'erasevariable', 1, (vm, a, n) => {
    for (const name of namesInput(a, 0, n)) vm.eraseVariable(name);
  }),
  command('workspace', 'erasepropertylist', 1, (vm, a, n) => {
    for (const name of namesInput(a, 0, n)) vm.workspace.propertyLists.delete(name.toLowerCase());
  }),
  command('workspace', 'eraseall', 0, (vm) => vm.workspace.eraseAll()),
  reporter('workspace', 'procedures', 0, (vm) => namesOf([...vm.workspace.procedures.values()].map((p) => p.name))),
  reporter('workspace', 'variables', 0, (vm) => namesOf(vm.workspace.globals.keys())),
  reporter('workspace', 'propertylists', 0, (vm) => namesOf(vm.workspace.propertyLists.keys())),
  reporter(
    'workspace',
    'contents',
    0,
    (vm) =>
      new LogoList([
        namesOf([...vm.workspace.procedures.values()].map((p) => p.name)),
        namesOf(vm.workspace.globals.keys()),
        namesOf(vm.workspace.propertyLists.keys()),
      ]),
  ),
  reporter('workspace', 'primitives', 0, (vm) => new LogoList(vm.commandTable.aliasLists().map((aliases) => new LogoList([...aliases])))),
  command('workspace', 'putproperty', 3, (vm, a, n) => {
    propertyList(vm, a, n, true)!.set(wordInput(a, 1, n), a[2]!);
  }),
  reporter('workspace', 'getproperty', 2, (vm, a, n) => propertyList(vm, a, n, false)?.get(wordInput(a, 1, n)) ?? LogoList.empty),
  command('workspace', 'removeproperty', 2, (vm, a, n) => {
    propertyList(vm, a, n, false)?.delete(wordInput(a, 1, n));
  }),
  reporter('workspace', 'propertylist', 1, (vm, a, n) => {
    const list = propertyList(vm, a, n, false);
    return new LogoList(list ? [...list].flat() : []);
  }),
  // These need the interface or the operating system, which arrive in later phases.
  command('workspace', 'edit', 1, (vm, a, n) => (vm.host.ui ?? notAvailable(n)).edit(namesInput(a, 0, n))),
  command('workspace', 'editall', 0, (vm, _a, n) => (vm.host.ui ?? notAvailable(n)).edit(undefined)),
  command('workspace', 'bye', 0, (vm, _a, n) => (vm.host.ui ?? notAvailable(n)).quit()),
  command('workspace', 'externalcommand', 1, (_vm, _a, n) => notAvailable(n)),
];

export const textCommands: readonly Command[] = [
  command('ui', 'print', 1, (vm, a) => vm.host.print(a.map(formatForPrint).join(' ')), { variadic: true }),
  command('ui', 'write', 1, (vm, a) => vm.host.write(formatForPrint(a[0]!))),
];

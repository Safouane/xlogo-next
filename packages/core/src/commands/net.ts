// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { LogoError } from '../errors';
import type { NetHost, Received } from '../host';
import { readListContents, splitDefinitions } from '../reader';
import { formatForPrint, listSource, LogoList, type Value } from '../values';
import type { Vm } from '../vm';
import type { Procedure } from '../workspace';
import { notAvailable, wordInput } from './args';

/**
 * The network commands, prefix `net` (sections 6.19 and 9.3). The host
 * speaks the protocol; the engine decides what to send and what a received
 * exchange does. Procedures received with `executetcp` apply only while the
 * received instructions run, and the listener's own come back afterwards
 * (decision N1). `externalcommand`, which product decision 2 keeps from
 * received programs, is not available at all.
 */

function net(vm: Vm, name: string): NetHost {
  return vm.host.net ?? notAvailable(name);
}

/** What `sendtcp` and `chattcp` send: a word, or a list's contents, as `print` shows them. */
const textOf = (value: Value): string => formatForPrint(value);

/** What `executetcp` runs on the other computer: a list's instructions, or a word. */
const instructionsOf = (value: Value): string => (value instanceof LogoList ? listSource(value) : formatForPrint(value));

/** All the procedures, as `.lgo` text without the main command (9.3). */
function proceduresText(vm: Vm): string {
  const { words } = vm.language;
  return [...vm.workspace.procedures.values()].map((procedure) => procedure.source(words.to, words.end)).join('\n\n');
}

/**
 * Runs received instructions with the received procedures (decision N1).
 * Each procedure it replaces, or that did not exist, is put back when the
 * instructions end, or when the program is abandoned by STOP or an error.
 */
function runReceived(vm: Vm, received: Extract<Received, { kind: 'execute' }>, name: string): void {
  const { words } = vm.language;
  const definitions = splitDefinitions(received.procedures, words.to, words.end).definitions;
  const replaced = new Map<string, Procedure | undefined>();
  for (const definition of definitions) {
    if (vm.isBuiltIn(definition.name)) throw new LogoError('error.isPrimitive', definition.name);
    const key = definition.name.toLowerCase();
    if (!replaced.has(key)) replaced.set(key, vm.workspace.procedures.get(key));
  }
  const restore = (): void => {
    for (const [key, previous] of replaced) {
      if (previous) vm.workspace.procedures.set(key, previous);
      else vm.workspace.procedures.delete(key);
    }
    vm.workspace.generation++;
  };
  try {
    for (const definition of definitions) vm.defineProcedure(definition);
  } catch (error) {
    restore();
    throw error;
  }
  let instructions: LogoList;
  try {
    instructions = readListContents(received.instructions.trim());
  } catch (error) {
    restore();
    throw error instanceof LogoError ? error : new LogoError('error.syntax', name);
  }
  vm.runListThen(instructions, restore);
}

export const netCommands: readonly Command[] = [
  command('net', 'listentcp', 0, (vm, _a, n) => {
    const received = net(vm, n).listen();
    if (received.kind === 'send') vm.host.print(received.data);
    else if (received.kind === 'execute') runReceived(vm, received, n);
    // A chat message shows in the chat window, which the host opens.
  }),
  command('net', 'executetcp', 2, (vm, a, n) => {
    net(vm, n).execute(wordInput(a, 0, n), proceduresText(vm), instructionsOf(a[1]!));
  }),
  command('net', 'chattcp', 2, (vm, a, n) => {
    net(vm, n).chat(wordInput(a, 0, n), textOf(a[1]!));
  }),
  reporter('net', 'sendtcp', 2, (vm, a, n) => {
    const reply = net(vm, n).send(wordInput(a, 0, n), textOf(a[1]!)).trim();
    return reply === '' ? new LogoList([]) : readListContents(reply);
  }),
];

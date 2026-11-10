// SPDX-License-Identifier: Apache-2.0
import type { Resolution } from './compiler';
import type { Value } from './values';
import type { Vm } from './vm';

/** Command groups of specification section 6. */
export type Prefix = 'turtle' | 'drawing' | 'color' | 'ui' | '3d' | 'math' | 'control' | 'list' | 'workspace' | 'file' | 'sound' | 'time' | 'net';

export interface Command {
  /** Longest English name, as in the captured command tables. */
  readonly key: string;
  readonly prefix: Prefix;
  /** Inputs in a normal call. */
  readonly arity: number;
  readonly outputs: boolean;
  /** Accepts any number of inputs when the call is in parentheses (section 3.5). */
  readonly variadic: boolean;
  /** Takes one more list input when an opening bracket literally follows (`if`, section 3.4). */
  readonly optionalList: boolean;
  /**
   * Runs the command. `args` is reused between calls: copy it before keeping
   * it. A command that changes control flow does so through the `Vm`.
   */
  run(vm: Vm, args: readonly Value[], name: string): Value | void;
}

export interface CommandOptions {
  readonly outputs?: boolean;
  readonly variadic?: boolean;
  readonly optionalList?: boolean;
}

export function command(prefix: Prefix, key: string, arity: number, run: Command['run'], options: CommandOptions = {}): Command {
  return {
    key,
    prefix,
    arity,
    run,
    outputs: options.outputs ?? false,
    variadic: options.variadic ?? false,
    optionalList: options.optionalList ?? false,
  };
}

/** A command that reports a value. */
export function reporter(prefix: Prefix, key: string, arity: number, run: Command['run'], options: CommandOptions = {}): Command {
  return command(prefix, key, arity, run, { ...options, outputs: true });
}

/** A language's command names, keyed by longest English name. */
export type NameTable = Readonly<Record<string, readonly string[]>>;

/**
 * Resolves one language's names. A name that two commands share resolves to
 * an ambiguity until item C18 settles which one runs; a name in the table
 * whose command belongs to a later phase resolves as unavailable.
 */
export class CommandTable {
  private readonly names = new Map<string, Resolution>();
  private readonly keys = new Map<string, Command>();

  constructor(
    commands: readonly Command[],
    readonly nameTable: NameTable,
  ) {
    for (const entry of commands) {
      if (!nameTable[entry.key]) throw new Error(`Command "${entry.key}" is missing from the language table`);
      this.keys.set(entry.key, entry);
    }
    const owners = new Map<string, string[]>();
    for (const [key, aliases] of Object.entries(nameTable)) {
      for (const alias of aliases) {
        const lower = alias.toLowerCase();
        const list = owners.get(lower) ?? [];
        if (!list.includes(key)) list.push(key);
        owners.set(lower, list);
      }
    }
    for (const [name, keys] of owners) {
      if (keys.length > 1) {
        this.names.set(name, { kind: 'ambiguous', keys });
        continue;
      }
      const key = keys[0]!;
      const found = this.keys.get(key);
      this.names.set(name, found ? { kind: 'command', command: found } : { kind: 'unavailable', key });
    }
  }

  resolve(lowerCaseName: string): Resolution | undefined {
    return this.names.get(lowerCaseName);
  }

  byKey(key: string): Command | undefined {
    return this.keys.get(key);
  }

  /** Whether a name belongs to a built-in command of this language, implemented or not. */
  isPrimitive(name: string): boolean {
    return this.names.has(name.toLowerCase());
  }

  /** One list of aliases per command, in table order, for `primitives`. */
  aliasLists(): readonly (readonly string[])[] {
    return Object.values(this.nameTable);
  }
}

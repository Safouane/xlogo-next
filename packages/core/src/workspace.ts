// SPDX-License-Identifier: Apache-2.0
import { compile, type Op, type Resolver, storeLocalOp } from './compiler';
import { type InputSpec, readListContents, type Token, tokenize } from './reader';
import { listSource, LogoList, type Value } from './values';

/** A user procedure, from `to ... end`, `define` or `load`. */
export class Procedure {
  readonly key: string;
  readonly requiredCount: number;
  private tokens: Token[] | undefined;
  private readonly code = new Map<number, Op[]>();
  private codeGeneration = -1;

  constructor(
    readonly name: string,
    readonly inputs: readonly InputSpec[],
    readonly lines: readonly string[],
  ) {
    this.key = name.toLowerCase();
    this.requiredCount = inputs.findIndex((input) => input.defaultValue !== undefined);
    if (this.requiredCount < 0) this.requiredCount = inputs.length;
  }

  get optionalCount(): number {
    return this.inputs.length - this.requiredCount;
  }

  /** Instructions for a call with `argc` inputs: defaults for the missing optional ones, then the body. */
  codeFor(argc: number, resolver: Resolver): Op[] {
    if (this.codeGeneration !== resolver.generation) {
      this.code.clear();
      this.codeGeneration = resolver.generation;
    }
    let ops = this.code.get(argc);
    if (!ops) {
      ops = [];
      for (const input of this.inputs.slice(argc)) {
        ops.push(...compile(tokenize(listSource(input.defaultValue!)), resolver, 'values'), storeLocalOp(input.name));
      }
      this.tokens ??= tokenize(this.lines.join('\n'));
      ops.push(...compile(this.tokens, resolver, 'statements'));
      this.code.set(argc, ops);
    }
    return ops;
  }

  /** The structure `text` reports and `define` accepts. */
  text(): LogoList {
    const header = this.inputs.map((input) =>
      input.defaultValue ? new LogoList([input.name, ...input.defaultValue.items]) : input.name,
    );
    const body = this.lines.filter((line) => line.trim() !== '').map((line) => readListContents(line));
    return new LogoList([new LogoList(header), ...body]);
  }

  /** The `to ... end` text, as the editor shows it and `save` writes it. */
  source(toWord: string, endWord: string): string {
    const header = this.inputs
      .map((input) => (input.defaultValue ? `[:${input.name} ${listSource(input.defaultValue)}]` : `:${input.name}`))
      .join(' ');
    return [`${toWord} ${this.name}${header ? ` ${header}` : ''}`, ...this.lines, endWord].join('\n');
  }
}

/** Procedures, global variables and property lists. */
export class Workspace {
  readonly procedures = new Map<string, Procedure>();
  /**
   * Procedures from the startup files (section 8.1). They act as read-only
   * built-in commands: they cannot be redefined or erased, and the editor and
   * `procedures` do not list them.
   */
  readonly library = new Map<string, Procedure>();
  readonly globals = new Map<string, Value>();
  readonly propertyLists = new Map<string, Map<string, Value>>();
  /** Changes whenever compiled code may be stale. */
  generation = 0;

  defineProcedure(procedure: Procedure): void {
    this.procedures.set(procedure.key, procedure);
    this.generation++;
  }

  defineLibraryProcedure(procedure: Procedure): void {
    this.library.set(procedure.key, procedure);
    this.generation++;
  }

  /** Puts procedures in this order, for the editor; any not named keep their place after them. */
  reorderProcedures(names: readonly string[]): void {
    const ordered = new Map<string, Procedure>();
    for (const name of names) {
      const procedure = this.procedures.get(name.toLowerCase());
      if (procedure) ordered.set(procedure.key, procedure);
    }
    for (const [key, procedure] of this.procedures) if (!ordered.has(key)) ordered.set(key, procedure);
    this.procedures.clear();
    for (const [key, procedure] of ordered) this.procedures.set(key, procedure);
  }

  eraseProcedure(name: string): void {
    if (this.procedures.delete(name.toLowerCase())) this.generation++;
  }

  eraseAll(): void {
    this.procedures.clear();
    this.globals.clear();
    this.propertyLists.clear();
    this.generation++;
  }
}

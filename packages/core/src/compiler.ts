// SPDX-License-Identifier: Apache-2.0
import type { Command } from './command';
import { LogoError } from './errors';
import type { Token } from './reader';
import type { Value } from './values';
import type { Procedure } from './workspace';

/**
 * Turns tokens into flat instructions for the stack machine. Parsing needs the
 * number of inputs of every name, so it happens when a list first runs and is
 * redone when the workspace changes. A statement that cannot be compiled yet
 * becomes a deferred instruction: it raises its error only when reached, or
 * compiles again if a procedure was defined in the meantime.
 */
export const OpCode = {
  Push: 0,
  Load: 1,
  Call: 2,
  CallProcedure: 3,
  EndStatement: 4,
  Deferred: 5,
  StoreLocal: 6,
} as const;
export type OpCode = (typeof OpCode)[keyof typeof OpCode];

export interface Op {
  readonly code: OpCode;
  readonly value: Value | undefined;
  /** The name as written, for messages and trace. */
  readonly name: string;
  readonly command: Command | undefined;
  readonly procedure: Procedure | undefined;
  readonly argc: number;
  /** For a procedure call: whether the caller uses its output. */
  readonly wantsValue: boolean;
  /** For a deferred statement: where to start compiling again, and why it failed. */
  readonly tokens: readonly Token[] | undefined;
  readonly tokenIndex: number;
  readonly error: LogoError | undefined;
  readonly generation: number;
}

export interface CompiledCode {
  generation: number;
  statements: Op[] | undefined;
  values: Op[] | undefined;
}

export type Resolution =
  | { kind: 'command'; command: Command }
  | { kind: 'procedure'; procedure: Procedure }
  | { kind: 'ambiguous'; keys: readonly string[] }
  | { kind: 'unavailable'; key: string };

export interface Resolver {
  readonly generation: number;
  resolve(lowerCaseName: string): Resolution | undefined;
  operator(symbol: string): Command;
}

/** Precedence of section 3.3, highest first: `* /`, `+ -`, comparisons, `& |`. */
const LEVELS: Readonly<Record<string, number>> = {
  '*': 4,
  '/': 4,
  '+': 3,
  '-': 3,
  '=': 2,
  '<': 2,
  '>': 2,
  '<=': 2,
  '>=': 2,
  '&': 1,
  '|': 1,
};
const UNARY_LEVEL = 5;

const BLANK = {
  value: undefined,
  name: '',
  command: undefined,
  procedure: undefined,
  argc: 0,
  wantsValue: false,
  tokens: undefined,
  tokenIndex: 0,
  error: undefined,
  generation: 0,
} as const;

/** `statements` checks that every statement uses its values; `values` leaves them on the stack. */
export type CompileMode = 'statements' | 'values';

export function compile(tokens: readonly Token[], resolver: Resolver, mode: CompileMode, start = 0): Op[] {
  return new Compiler(tokens, resolver).run(mode, start);
}

class Compiler {
  private i = 0;
  private readonly ops: Op[] = [];

  constructor(
    private readonly tokens: readonly Token[],
    private readonly resolver: Resolver,
  ) {}

  run(mode: CompileMode, start: number): Op[] {
    this.i = start;
    while (this.i < this.tokens.length) {
      const statementStart = this.i;
      const opsBefore = this.ops.length;
      try {
        this.expression(0, true);
      } catch (error) {
        if (!(error instanceof LogoError)) throw error;
        this.ops.length = opsBefore;
        this.ops.push({
          ...BLANK,
          code: OpCode.Deferred,
          name: mode,
          tokens: this.tokens,
          tokenIndex: statementStart,
          error,
          generation: this.resolver.generation,
        });
        return this.ops;
      }
      if (mode === 'statements') this.ops.push({ ...BLANK, code: OpCode.EndStatement });
    }
    return this.ops;
  }

  private expression(minimumLevel: number, atStatementStart: boolean): void {
    if (this.primary(atStatementStart)) return;
    for (;;) {
      const token = this.tokens[this.i];
      if (token?.kind !== 'operator') return;
      const level = LEVELS[token.value]!;
      if (level <= minimumLevel) return;
      this.i++;
      this.expression(level, false);
      this.call(this.resolver.operator(token.value), token.value, 2);
    }
  }

  /** Compiles one operand. Returns true for a command that outputs nothing, which ends the statement. */
  private primary(atStatementStart: boolean): boolean {
    const token = this.tokens[this.i];
    if (!token) throw new LogoError('error.missingInput');
    this.i++;
    switch (token.kind) {
      case 'number':
      case 'word':
        this.ops.push({ ...BLANK, code: OpCode.Push, value: token.value });
        return false;
      case 'variable':
        this.ops.push({ ...BLANK, code: OpCode.Load, name: token.name });
        return false;
      case 'list':
        this.ops.push({ ...BLANK, code: OpCode.Push, value: token.list });
        return false;
      case '(':
        this.parenthesised(atStatementStart);
        return false;
      case ')':
        throw new LogoError('error.syntax', ')');
      case 'operator':
        // `-` negates wherever no value comes before it (section 3.3).
        if (token.value !== '-') throw new LogoError('error.syntax', token.value);
        this.expression(UNARY_LEVEL, false);
        this.call(this.resolver.operator('minus'), '-', 1);
        return false;
      case 'name':
        return this.callByName(token.name, token.text, atStatementStart, false);
    }
  }

  private parenthesised(atStatementStart: boolean): void {
    const next = this.tokens[this.i];
    if (next?.kind === 'name') {
      const target = this.resolver.resolve(next.name);
      const general =
        (target?.kind === 'command' && target.command.variadic) ||
        (target?.kind === 'procedure' && target.procedure.optionalCount > 0);
      if (general) {
        this.i++;
        this.callByName(next.name, next.text, atStatementStart, true);
        this.closeParenthesis();
        return;
      }
    }
    this.expression(0, false);
    this.closeParenthesis();
  }

  private closeParenthesis(): void {
    if (this.tokens[this.i]?.kind !== ')') throw new LogoError('error.syntax', '(');
    this.i++;
  }

  /** In the general form, inputs run up to the closing parenthesis. */
  private callByName(name: string, text: string, atStatementStart: boolean, general: boolean): boolean {
    const target = this.resolver.resolve(name);
    if (!target) throw new LogoError('error.unknownName', text);
    if (target.kind === 'ambiguous') throw new LogoError('error.ambiguousName', `${text}: ${target.keys.join(', ')}`);
    if (target.kind === 'unavailable') throw new LogoError('error.notAvailable', text);

    if (target.kind === 'command') {
      const command = target.command;
      if (!atStatementStart && !command.outputs) throw new LogoError('error.missingInput', text);
      const argc = general ? this.inputsToParenthesis() : this.inputs(command.arity, text);
      if (!general && command.optionalList && this.tokens[this.i]?.kind === 'list') {
        this.expression(0, false);
        this.call(command, text, argc + 1);
      } else {
        this.call(command, text, argc);
      }
      return !command.outputs;
    }

    const procedure = target.procedure;
    let argc: number;
    if (general) {
      argc = this.inputsToParenthesis();
      if (argc < procedure.requiredCount) throw new LogoError('error.missingInput', text);
      if (argc > procedure.inputs.length) throw new LogoError('error.syntax', `(${text}`);
    } else {
      argc = this.inputs(procedure.requiredCount, text);
    }
    this.ops.push({ ...BLANK, code: OpCode.CallProcedure, name: text, procedure, argc, wantsValue: !atStatementStart });
    return false;
  }

  private inputs(count: number, name: string): number {
    for (let n = 0; n < count; n++) {
      const next = this.tokens[this.i];
      if (!next || next.kind === ')') throw new LogoError('error.missingInput', name);
      if (next.kind === 'name') {
        const target = this.resolver.resolve(next.name);
        if (target?.kind === 'command' && !target.command.outputs) throw new LogoError('error.missingInput', name);
      }
      this.expression(0, false);
    }
    return count;
  }

  private inputsToParenthesis(): number {
    let count = 0;
    while (this.i < this.tokens.length && this.tokens[this.i]!.kind !== ')') {
      this.expression(0, false);
      count++;
    }
    return count;
  }

  private call(command: Command, name: string, argc: number): void {
    this.ops.push({ ...BLANK, code: OpCode.Call, name, command, argc });
  }
}

/** Instructions that evaluate default values and store them, for optional inputs left out. */
export function storeLocalOp(name: string): Op {
  return { ...BLANK, code: OpCode.StoreLocal, name };
}

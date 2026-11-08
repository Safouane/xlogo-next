// SPDX-License-Identifier: Apache-2.0
import type { Command, CommandTable } from './commands';
import { LogoError } from './errors';
import { groupLists, type Token, tokenize } from './reader';
import { LogoList, type Value } from './values';

/**
 * The evaluator is a small stack machine. Each list compiles to flat
 * instructions, and control flow lives in an explicit frame stack rather than
 * on the JavaScript stack, so a slice can stop and resume at any instruction.
 */
const enum OpCode {
  Push,
  Load,
  Call,
  EndStatement,
}

export interface Op {
  readonly code: OpCode;
  readonly value: Value | undefined;
  readonly name: string;
  readonly command: Command | undefined;
}

const enum FrameKind {
  Program,
  Repeat,
  Forever,
}

class Frame {
  pc = 0;
  iteration = 1;

  constructor(
    readonly ops: Op[],
    readonly kind: FrameKind,
    readonly count: number,
  ) {}
}

/** What a turtle-drawing or text-printing command can do to the outside world. */
export interface EngineHost {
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
  print(text: string): void;
  /** Blocks for the given number of milliseconds, or until STOP. */
  sleep(milliseconds: number): void;
  random(limit: number): number;
}

export type SliceResult = 'running' | 'done';

const binaryOperators: Readonly<Record<string, { level: number; key: string }>> = {
  '*': { level: 2, key: 'product' },
  '/': { level: 2, key: 'divide' },
  '+': { level: 1, key: 'sum' },
  '-': { level: 1, key: 'difference' },
};

class Compiler {
  private i = 0;
  private readonly ops: Op[] = [];

  constructor(
    private readonly tokens: readonly Token[],
    private readonly table: CommandTable,
  ) {}

  compile(): Op[] {
    while (this.i < this.tokens.length) {
      this.expression(0, true);
      this.ops.push({ code: OpCode.EndStatement, value: undefined, name: '', command: undefined });
    }
    return this.ops;
  }

  private expression(minimumLevel: number, atStatementStart: boolean): void {
    const startedWithCommand = this.primary(atStatementStart);
    if (startedWithCommand) return;
    for (;;) {
      const token = this.tokens[this.i];
      if (token?.kind !== 'operator') return;
      const operator = binaryOperators[token.value];
      if (!operator || operator.level <= minimumLevel) return;
      this.i++;
      this.expression(operator.level, false);
      this.emitCall(this.table.byKey(operator.key)!, token.value);
    }
  }

  /** Returns true when a command that outputs nothing was compiled as a statement. */
  private primary(atStatementStart: boolean): boolean {
    const token = this.tokens[this.i];
    if (!token) throw new LogoError('error.missingInput');
    this.i++;
    switch (token.kind) {
      case 'number':
      case 'word':
        this.ops.push({ code: OpCode.Push, value: token.value, name: '', command: undefined });
        return false;
      case 'variable':
        this.ops.push({ code: OpCode.Load, value: undefined, name: token.value, command: undefined });
        return false;
      case 'list':
        this.ops.push({ code: OpCode.Push, value: token.list, name: '', command: undefined });
        return false;
      case '(':
        this.expression(0, false);
        if (this.tokens[this.i]?.kind !== ')') throw new LogoError('error.syntax', 'missing )');
        this.i++;
        return false;
      case ')':
      case '[':
      case ']':
        throw new LogoError('error.syntax', `unexpected ${token.kind}`);
      case 'operator':
        if (token.value !== '-') throw new LogoError('error.syntax', `unexpected ${token.value}`);
        this.expression(2, false);
        this.emitCall(this.table.byKey('minus')!, '-');
        return false;
      case 'name': {
        const command = this.table.byName(token.value);
        if (!command) throw new LogoError('error.unknownName', token.text);
        if (!atStatementStart && !command.outputs) throw new LogoError('error.missingInput', token.text);
        for (let n = 0; n < command.arity; n++) {
          if (this.i >= this.tokens.length) throw new LogoError('error.missingInput', token.text);
          const next = this.tokens[this.i];
          if (next?.kind === ')') throw new LogoError('error.missingInput', token.text);
          this.expression(0, false);
        }
        this.emitCall(command, token.text);
        return !command.outputs;
      }
    }
  }

  private emitCall(command: Command, name: string): void {
    this.ops.push({ code: OpCode.Call, value: undefined, name, command });
  }
}

export class Vm {
  private readonly frames: Frame[] = [];
  private readonly stack: Value[] = [];
  private readonly variables = new Map<string, Value>();
  private readonly arguments_: Value[] = [];
  /** Number of Logo instructions completed, for the benchmark report. */
  statements = 0;

  constructor(
    readonly host: EngineHost,
    private readonly table: CommandTable,
  ) {}

  /** Compiles and queues a program. Throws LogoError on a compile problem. */
  load(source: string): void {
    this.frames.length = 0;
    this.stack.length = 0;
    this.statements = 0;
    this.frames.push(new Frame(new Compiler(groupLists(tokenize(source)), this.table).compile(), FrameKind.Program, 1));
  }

  /** Runs up to `budget` operations, then returns so the caller can yield. */
  runSlice(budget: number): SliceResult {
    const { frames, stack } = this;
    for (let spent = 0; spent < budget; spent++) {
      const frame = frames[frames.length - 1];
      if (!frame) return 'done';
      if (frame.pc >= frame.ops.length) {
        if (frame.kind === FrameKind.Forever || (frame.kind === FrameKind.Repeat && frame.iteration < frame.count)) {
          frame.iteration++;
          frame.pc = 0;
        } else {
          frames.pop();
        }
        continue;
      }
      const op = frame.ops[frame.pc++]!;
      switch (op.code) {
        case OpCode.Push:
          stack.push(op.value!);
          break;
        case OpCode.Load: {
          const value = this.variables.get(op.name);
          if (value === undefined) throw new LogoError('error.undefinedVariable', op.name);
          stack.push(value);
          break;
        }
        case OpCode.EndStatement:
          this.statements++;
          if (stack.length > 0) {
            const unused = stack.pop()!;
            stack.length = 0;
            throw new LogoError('error.unusedValue', String(unused instanceof LogoList ? '[...]' : unused));
          }
          break;
        case OpCode.Call: {
          const command = op.command!;
          const arity = command.arity;
          const args = this.arguments_;
          args.length = arity;
          for (let n = arity - 1; n >= 0; n--) args[n] = stack.pop()!;
          const result = command.run(this, args, op.name);
          if (result !== undefined) stack.push(result);
          break;
        }
      }
    }
    return frames.length === 0 ? 'done' : 'running';
  }

  pushRepeat(list: LogoList, count: number): void {
    if (count > 0) this.frames.push(new Frame(this.codeFor(list), FrameKind.Repeat, count));
  }

  pushForever(list: LogoList): void {
    this.frames.push(new Frame(this.codeFor(list), FrameKind.Forever, 0));
  }

  /** The iteration of the innermost `repeat` or `forever`, counting from 1. */
  repeatCount(): number {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const frame = this.frames[i]!;
      if (frame.kind !== FrameKind.Program) return frame.iteration;
    }
    return -1;
  }

  setVariable(name: string, value: Value): void {
    this.variables.set(name.toLowerCase(), value);
  }

  private codeFor(list: LogoList): Op[] {
    return (list.code ??= new Compiler(list.tokens, this.table).compile());
  }
}

// SPDX-License-Identifier: Apache-2.0
import { type Command, CommandTable, type NameTable } from './command';
import { compile, type CompileMode, type Op, type Resolution, type Resolver } from './compiler';
import { isHostError, LogoError } from './errors';
import type { EngineHost } from './host';
import { DigitSetting } from './number';
import { type ProcedureSource, splitDefinitions, tokenize } from './reader';
import { formatValue, listSource, LogoList, type Value, wordText } from './values';
import { Procedure, Workspace } from './workspace';

/** Language-specific words of `language-words.json`, plus the word `trace` uses for "returns". */
export interface LanguageWords {
  readonly to: string;
  readonly end: string;
  readonly true: string;
  readonly false: string;
  readonly mainCommandLabel: string;
  readonly returns: string;
  /** The seven note names of `sequence` (6.15), keyed as in `language-words.json`. */
  readonly notes: Readonly<Record<string, string>>;
  /** Text style names for `setstyle` and `style` (6.6), keyed as in `language-words.json`. */
  readonly styles: Readonly<Record<string, string>>;
}

export interface Language {
  readonly code: string;
  /** Every command's names in this language, keyed by longest English name. */
  readonly names: NameTable;
  readonly words: LanguageWords;
}

export interface VmOptions {
  /** Deepest allowed nesting of procedure calls. */
  readonly recursionLimit?: number;
}

export const FrameKind = {
  /** A program from the command line or a file. */
  Program: 0,
  Procedure: 1,
  /** A loop body; the loop decides what happens when the body ends. */
  Loop: 2,
  /** A list run in place, as by `run` or `if`. `stop` passes through it. */
  Run: 3,
  /** Expressions whose values are handed to a callback, as for the `for` header. */
  Collect: 4,
} as const;
export type FrameKind = (typeof FrameKind)[keyof typeof FrameKind];

export interface Loop {
  /** Whether `repcount` reports this loop's iteration. */
  readonly countsRepeats: boolean;
  readonly iteration: number;
  /** Called when the frame's instructions run out. Prepares the next pass, or returns false when the loop is over. */
  advance(vm: Vm, frame: Frame): boolean;
}

export class Frame {
  pc = 0;
  /** Procedure frames only. A null value is a local made by `local` with no value yet. */
  locals: Map<string, Value | null> | undefined;
  parentProcedure: Frame | undefined;
  procedureName = '';
  wantsValue = false;
  loop: Loop | undefined;
  collect: ((values: Value[]) => void) | undefined;

  constructor(
    public ops: Op[],
    readonly kind: FrameKind,
    readonly base: number,
  ) {}
}

export type SliceResult = 'running' | 'done';

/** Words up to this many characters and lists up to this many items; beyond is `error.outOfMemory`. */
export const SIZE_LIMIT = 1_000_000;
const DEFAULT_RECURSION_LIMIT = 10_000;

const OPERATOR_KEYS: Readonly<Record<string, string>> = {
  '+': 'sum',
  '-': 'difference',
  '*': 'product',
  '/': 'divide',
  '=': 'equal?',
  '<': 'less?',
  '>': 'greater?',
  '<=': 'lessorequal?',
  '>=': 'greaterorequal?',
  '&': 'and',
  '|': 'or',
  minus: 'minus',
};

/**
 * The evaluator: a stack machine whose control flow lives in an explicit frame
 * stack rather than on the JavaScript stack, so that a slice can stop and
 * resume at any instruction and deep recursion costs no native stack.
 */
export class Vm implements Resolver {
  readonly workspace = new Workspace();
  readonly digits = new DigitSetting();
  private readonly frames: Frame[] = [];
  private readonly stack: Value[] = [];
  private readonly args: Value[] = [];
  private table: CommandTable;
  private procedureFrame: Frame | undefined;
  private depth = 0;
  private readonly recursionLimit: number;

  /** Number of Logo statements completed, for the benchmark report. */
  statements = 0;
  tracing = false;
  /** When the `countdown` timer ends, in host uptime milliseconds. */
  countdownEnd = 0;
  /** The command a `.lgo` file asks to run after loading (section 9.1). */
  mainCommand = '';
  /** State owned by the file commands. */
  fileState: unknown;
  /** State owned by the sound commands. */
  soundState: unknown;
  /** State owned by the on-screen control commands. */
  controlState: unknown;

  constructor(
    readonly host: EngineHost,
    private readonly commands: readonly Command[],
    private languageInUse: Language,
    options: VmOptions = {},
  ) {
    this.table = new CommandTable(commands, languageInUse.names);
    this.recursionLimit = options.recursionLimit ?? DEFAULT_RECURSION_LIMIT;
  }

  get language(): Language {
    return this.languageInUse;
  }

  get commandTable(): CommandTable {
    return this.table;
  }

  /** Changes the command language. Compiled code is redone on next use. */
  setLanguage(language: Language): void {
    this.table = new CommandTable(this.commands, language.names);
    this.languageInUse = language;
    this.workspace.generation++;
  }

  get generation(): number {
    return this.workspace.generation;
  }

  get running(): boolean {
    return this.frames.length > 0;
  }

  resolve(name: string): Resolution | undefined {
    const builtIn = this.table.resolve(name);
    if (builtIn) return builtIn;
    const procedure = this.workspace.library.get(name) ?? this.workspace.procedures.get(name);
    return procedure ? { kind: 'procedure', procedure } : undefined;
  }

  operator(symbol: string): Command {
    return this.table.byKey(OPERATOR_KEYS[symbol]!)!;
  }

  /**
   * Defines the `to ... end` blocks of a source text and queues the rest to
   * run. Throws `LogoError` if a definition is malformed.
   */
  load(source: string): void {
    this.reset();
    this.statements = 0;
    const split = splitDefinitions(source, this.languageInUse.words.to, this.languageInUse.words.end);
    for (const definition of split.definitions) this.defineProcedure(definition);
    this.frames.push(new Frame(compile(tokenize(split.program), this, 'statements'), FrameKind.Program, 0));
  }

  /**
   * Defines the procedures in a text, as the editor does, all or none: a
   * malformed block or a built-in name changes nothing. Text outside the
   * blocks is ignored. Returns the names defined.
   */
  defineFromSource(source: string): string[] {
    const split = splitDefinitions(source, this.languageInUse.words.to, this.languageInUse.words.end);
    for (const definition of split.definitions) {
      if (this.isBuiltIn(definition.name)) throw new LogoError('error.isPrimitive', definition.name);
    }
    return split.definitions.map((definition) => this.defineProcedure(definition).name);
  }

  /** A command name, or a procedure of the startup files, which act as built-in commands. */
  isBuiltIn(name: string): boolean {
    return this.table.isPrimitive(name) || this.workspace.library.has(name.toLowerCase());
  }

  /** Defines the procedures of a startup file's text as read-only built-in commands. Returns their names. */
  defineLibrary(source: string): string[] {
    const split = splitDefinitions(source.replace(/^\uFEFF/, ''), this.languageInUse.words.to, this.languageInUse.words.end);
    return split.definitions.map((definition) => {
      if (this.table.isPrimitive(definition.name)) throw new LogoError('error.isPrimitive', definition.name);
      const procedure = new Procedure(definition.name, definition.inputs, definition.lines);
      this.workspace.procedures.delete(procedure.key);
      this.workspace.defineLibraryProcedure(procedure);
      return procedure.name;
    });
  }

  defineProcedure(source: ProcedureSource): Procedure {
    if (this.isBuiltIn(source.name)) throw new LogoError('error.isPrimitive', source.name);
    const procedure = new Procedure(source.name, source.inputs, source.lines);
    this.workspace.defineProcedure(procedure);
    return procedure;
  }

  /** Work to finish when a list run by `runListThen` ends or is abandoned. */
  private readonly pendingEnds = new Set<() => void>();

  /**
   * Runs a list in place, then `done` when it ends. If the program is
   * abandoned first, by STOP or an error, `done` runs when the engine is
   * next reset, at the latest when the next program starts.
   */
  runListThen(list: LogoList, done: () => void): void {
    let ended = false;
    const end = (): void => {
      if (ended) return;
      ended = true;
      this.pendingEnds.delete(end);
      done();
    };
    this.pendingEnds.add(end);
    this.pushLoop(this.codeFor(list, 'statements'), {
      countsRepeats: false,
      iteration: 0,
      advance: () => {
        end();
        return false;
      },
    });
  }

  /** Abandons whatever is running. */
  reset(): void {
    for (const end of [...this.pendingEnds]) end();
    this.frames.length = 0;
    this.stack.length = 0;
    this.procedureFrame = undefined;
    this.depth = 0;
  }

  /** Runs up to `budget` instructions, then returns so the caller can yield. */
  runSlice(budget: number): SliceResult {
    try {
      return this.execute(budget);
    } catch (error) {
      const procedure = this.procedureFrame?.procedureName;
      this.reset();
      const logoError =
        error instanceof LogoError
          ? error
          : isHostError(error)
            ? new LogoError(error.logoKey, error.detail)
            : error instanceof RangeError
            ? new LogoError('error.outOfMemory', error.message)
            : undefined;
      if (!logoError) throw error;
      logoError.procedure ??= procedure;
      throw logoError;
    }
  }

  private execute(budget: number): SliceResult {
    const { frames, stack } = this;
    for (let spent = 0; spent < budget; spent++) {
      const frame = frames[frames.length - 1];
      if (!frame) return 'done';
      if (frame.pc >= frame.ops.length) {
        this.finishFrame(frame);
        continue;
      }
      const op = frame.ops[frame.pc++]!;
      // Literal cases, which V8 compiles to a jump table; they must match `OpCode`.
      switch (op.code) {
        case 0: // OpCode.Push
          stack.push(op.value!);
          break;
        case 1: // OpCode.Load
          stack.push(this.variable(op.name));
          break;
        case 2: { // OpCode.Call
          const argc = op.argc;
          const args = this.args;
          args.length = argc;
          for (let n = argc - 1; n >= 0; n--) args[n] = stack.pop()!;
          const result = op.command!.run(this, args, op.name);
          if (result !== undefined) stack.push(result);
          break;
        }
        case 3: // OpCode.CallProcedure
          this.callProcedure(op);
          break;
        case 4: // OpCode.EndStatement
          this.statements++;
          if (stack.length > frame.base) {
            const unused = stack[stack.length - 1]!;
            stack.length = frame.base;
            throw new LogoError('error.unusedValue', formatValue(unused));
          }
          break;
        case 5: // OpCode.Deferred
          if (op.generation === this.generation) throw new LogoError(op.error!.key, op.error!.detail);
          frame.ops = compile(op.tokens!, this, op.name as CompileMode, op.tokenIndex);
          frame.pc = 0;
          break;
        case 6: // OpCode.StoreLocal
          frame.locals!.set(op.name, stack.pop()!);
          break;
      }
    }
    return frames.length === 0 ? 'done' : 'running';
  }

  private finishFrame(frame: Frame): void {
    switch (frame.kind) {
      case FrameKind.Program:
      case FrameKind.Run:
        this.frames.pop();
        break;
      case FrameKind.Loop:
        if (!frame.loop!.advance(this, frame)) {
          this.stack.length = frame.base;
          this.frames.pop();
        }
        break;
      case FrameKind.Procedure:
        this.returnFrom(frame, undefined);
        break;
      case FrameKind.Collect: {
        const values = this.stack.splice(frame.base);
        this.frames.pop();
        frame.collect!(values);
        break;
      }
    }
  }

  private callProcedure(op: Op): void {
    if (this.depth >= this.recursionLimit) throw new LogoError('error.recursionLimit', op.name);
    const procedure = op.procedure!;
    const { stack } = this;
    const base = stack.length - op.argc;
    const locals = new Map<string, Value | null>();
    for (let n = 0; n < op.argc; n++) locals.set(procedure.inputs[n]!.name, stack[base + n]!);
    if (this.tracing) {
      const inputs = stack.slice(base).map(formatValue);
      this.host.print(`${'  '.repeat(this.depth)}${[op.name, ...inputs].join(' ')}`);
    }
    stack.length = base;
    const frame = new Frame(procedure.codeFor(op.argc, this), FrameKind.Procedure, base);
    frame.locals = locals;
    frame.procedureName = op.name;
    frame.wantsValue = op.wantsValue;
    frame.parentProcedure = this.procedureFrame;
    this.procedureFrame = frame;
    this.depth++;
    this.frames.push(frame);
  }

  private returnFrom(procedureFrame: Frame, value: Value | undefined): void {
    const { frames } = this;
    while (frames.length > 0 && frames.pop() !== procedureFrame);
    this.stack.length = procedureFrame.base;
    this.procedureFrame = procedureFrame.parentProcedure;
    this.depth--;
    if (value === undefined) {
      if (procedureFrame.wantsValue) throw new LogoError('error.missingInput', procedureFrame.procedureName);
      return;
    }
    if (this.tracing) {
      const { returns } = this.languageInUse.words;
      this.host.print(`${'  '.repeat(this.depth)}${procedureFrame.procedureName} ${returns} ${formatValue(value)}`);
    }
    this.stack.push(value);
  }

  // Control flow, for the control commands.

  /** Compiled instructions for a list, cached until the workspace changes. */
  codeFor(list: LogoList, mode: CompileMode): Op[] {
    let cache = list.cache;
    if (!cache || cache.generation !== this.generation) {
      cache = list.cache = { generation: this.generation, statements: undefined, values: undefined };
    }
    return (cache[mode] ??= compile(tokenize(listSource(list)), this, mode));
  }

  /** Runs a list in place: `run`, `if`, `ifelse`. */
  runList(list: LogoList): void {
    this.frames.push(new Frame(this.codeFor(list, 'statements'), FrameKind.Run, this.stack.length));
  }

  /** Starts a loop whose first pass runs `ops`. */
  pushLoop(ops: Op[], loop: Loop): void {
    const frame = new Frame(ops, FrameKind.Loop, this.stack.length);
    frame.loop = loop;
    this.frames.push(frame);
  }

  /** Evaluates a list's expressions and hands their values to `then`. */
  evaluate(list: LogoList, then: (values: Value[]) => void): void {
    const frame = new Frame(this.codeFor(list, 'values'), FrameKind.Collect, this.stack.length);
    frame.collect = then;
    this.frames.push(frame);
  }

  /** Takes the single value a loop's test left on the stack. */
  takeTestValue(frame: Frame, commandName: string): Value {
    const count = this.stack.length - frame.base;
    if (count === 0) throw new LogoError('error.missingInput', commandName);
    const value = this.stack.pop()!;
    if (count > 1) {
      this.stack.length = frame.base;
      throw new LogoError('error.unusedValue', formatValue(value));
    }
    return value;
  }

  /** `stop`: leave the innermost loop of the current procedure, otherwise the procedure itself. */
  stop(): void {
    const { frames } = this;
    for (let i = frames.length - 1; i >= 0; i--) {
      const frame = frames[i]!;
      if (frame.kind === FrameKind.Loop) {
        frames.length = i;
        this.stack.length = frame.base;
        return;
      }
      if (frame.kind === FrameKind.Procedure) {
        this.returnFrom(frame, undefined);
        return;
      }
    }
    this.reset();
  }

  /** `output`: leave the current procedure with a value. */
  output(value: Value): void {
    if (!this.procedureFrame) throw new LogoError('error.notInProcedure');
    this.returnFrom(this.procedureFrame, value);
  }

  stopAll(): void {
    this.reset();
  }

  /** The iteration of the innermost `repeat` or `forever`, counting from 1, or -1 outside one. */
  repeatCount(): number {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const loop = this.frames[i]!.loop;
      if (loop?.countsRepeats) return loop.iteration;
    }
    return -1;
  }

  // Variables, with the scope of section 3.7.

  /** The value of `:name`: a local of the current procedure, otherwise a global. */
  variable(name: string): Value {
    const local = this.procedureFrame?.locals!.get(name);
    if (local !== undefined) {
      if (local === null) throw new LogoError('error.undefinedVariable', name);
      return local;
    }
    const global = this.workspace.globals.get(name);
    if (global === undefined) throw new LogoError('error.undefinedVariable', name);
    return global;
  }

  hasVariable(name: string): boolean {
    const key = name.toLowerCase();
    const local = this.procedureFrame?.locals!.get(key);
    if (local !== undefined) return local !== null;
    return this.workspace.globals.has(key);
  }

  /** `make`: an existing local of the current procedure, otherwise a global. */
  make(name: string, value: Value): void {
    const key = name.toLowerCase();
    const locals = this.procedureFrame?.locals;
    if (locals?.has(key)) locals.set(key, value);
    else this.workspace.globals.set(key, value);
  }

  /** `local` and `localmake`. Outside a procedure, the variable is global. */
  makeLocal(name: string, value: Value | null): void {
    const key = name.toLowerCase();
    const locals = this.procedureFrame?.locals;
    if (locals) locals.set(key, value);
    else if (value !== null) this.workspace.globals.set(key, value);
  }

  eraseVariable(name: string): void {
    const key = name.toLowerCase();
    const locals = this.procedureFrame?.locals;
    if (locals?.has(key)) locals.delete(key);
    else this.workspace.globals.delete(key);
  }

  /** Whether a procedure is running, so that loop variables are made local to it. */
  get inProcedure(): boolean {
    return this.procedureFrame !== undefined;
  }

  // Conditions: the active language's true and false words (section 3.1).

  bool(value: boolean): string {
    return value ? this.languageInUse.words.true : this.languageInUse.words.false;
  }

  truth(value: Value, commandName: string): boolean {
    if (!(value instanceof LogoList)) {
      const text = wordText(value, commandName).toLowerCase();
      if (text === this.languageInUse.words.true.toLowerCase()) return true;
      if (text === this.languageInUse.words.false.toLowerCase()) return false;
    }
    throw new LogoError('error.wrongType', `${commandName}: ${formatValue(value)}`);
  }

  /** Raises `error.outOfMemory` for a word or list beyond the engine's cap. */
  checkSize(size: number, commandName: string): void {
    if (size > SIZE_LIMIT) throw new LogoError('error.outOfMemory', commandName);
  }
}

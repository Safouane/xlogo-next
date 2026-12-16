// SPDX-License-Identifier: Apache-2.0
import { LogoError } from './errors';
import { isNumberText, literalValue } from './number';
import { LogoList, type Value } from './values';

/** Source reading rules of specification section 3.2. */
export type Token =
  | { kind: 'number'; value: number | string; text: string }
  | { kind: 'word'; value: string }
  | { kind: 'variable'; name: string; text: string }
  | { kind: 'name'; name: string; text: string }
  | { kind: 'operator'; value: string }
  | { kind: 'list'; list: LogoList }
  | { kind: '(' }
  | { kind: ')' };

const OPERATOR_CHARACTERS = new Set(['+', '-', '*', '/', '=', '<', '>', '&', '|']);
const isSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v' || c === ' ';

/** Characters that end a quoted word. Operators do not, so `"a+b` is one word. */
const endsQuotedWord = (c: string): boolean => isSpace(c) || c === '[' || c === ']' || c === '(' || c === ')' || c === '#';
/** Characters that end a name, number or variable. */
const endsName = (c: string): boolean => endsQuotedWord(c) || OPERATOR_CHARACTERS.has(c) || c === '"';
/** Characters that end a word inside a list. Parentheses and operators belong to the word. */
const endsListWord = (c: string): boolean => isSpace(c) || c === '[' || c === ']' || c === '#';

const ESCAPED: Readonly<Record<string, string>> = { n: '\n', ' ': ' ', '\\': '\\', '(': '(', ')': ')', '[': '[', ']': ']', '#': '#' };

class Scanner {
  i = 0;

  constructor(readonly source: string) {}

  get done(): boolean {
    return this.i >= this.source.length;
  }

  peek(): string {
    return this.source.charAt(this.i);
  }

  skipComment(): void {
    while (this.i < this.source.length && this.source.charAt(this.i) !== '\n') this.i++;
  }

  /** Reads characters up to a delimiter, applying the backslash escapes of 3.2. */
  readWord(ends: (c: string) => boolean): { text: string; raw: string; escaped: boolean } {
    const start = this.i;
    let text = '';
    let escaped = false;
    while (this.i < this.source.length) {
      const c = this.source.charAt(this.i);
      if (c === '\\') {
        escaped = true;
        const next = this.source.charAt(this.i + 1);
        const replacement = ESCAPED[next];
        if (replacement !== undefined) {
          text += replacement;
          this.i += 2;
        } else {
          // Any other lone backslash is ignored.
          this.i++;
        }
        continue;
      }
      if (ends(c)) break;
      text += c;
      this.i++;
    }
    return { text, raw: this.source.slice(start, this.i), escaped };
  }

  /** Reads a list after its opening bracket, up to and including the matching one. */
  readList(): LogoList {
    const contentStart = this.i;
    const items: Value[] = [];
    while (this.i < this.source.length) {
      const c = this.peek();
      if (isSpace(c)) {
        this.i++;
      } else if (c === '#') {
        this.skipComment();
      } else if (c === '[') {
        this.i++;
        items.push(this.readList());
      } else if (c === ']') {
        const source = this.source.slice(contentStart, this.i);
        this.i++;
        return new LogoList(items, source);
      } else {
        items.push(this.readWord(endsListWord).text);
      }
    }
    throw new LogoError('error.syntax', '[');
  }
}

export function tokenize(source: string): Token[] {
  const scanner = new Scanner(source);
  const tokens: Token[] = [];
  while (!scanner.done) {
    const c = scanner.peek();
    if (isSpace(c)) {
      scanner.i++;
    } else if (c === '#') {
      scanner.skipComment();
    } else if (c === '[') {
      scanner.i++;
      tokens.push({ kind: 'list', list: scanner.readList() });
    } else if (c === ']') {
      throw new LogoError('error.syntax', ']');
    } else if (c === '(' || c === ')') {
      tokens.push({ kind: c });
      scanner.i++;
    } else if (OPERATOR_CHARACTERS.has(c)) {
      const next = source.charAt(scanner.i + 1);
      if ((c === '<' || c === '>') && next === '=') {
        tokens.push({ kind: 'operator', value: `${c}=` });
        scanner.i += 2;
      } else {
        tokens.push({ kind: 'operator', value: c });
        scanner.i++;
      }
    } else if (c === '"') {
      scanner.i++;
      tokens.push({ kind: 'word', value: scanner.readWord(endsQuotedWord).text });
    } else if (c === ':') {
      scanner.i++;
      const { text } = scanner.readWord(endsName);
      tokens.push({ kind: 'variable', name: text.toLowerCase(), text });
    } else {
      const { text, escaped } = scanner.readWord(endsName);
      if (!escaped && isNumberText(text)) tokens.push({ kind: 'number', value: literalValue(text), text });
      else tokens.push({ kind: 'name', name: text.toLowerCase(), text });
    }
  }
  return tokens;
}

/** Reads text as the contents of a list, as `readlineflow` does with a line. */
export function readListContents(text: string): LogoList {
  const scanner = new Scanner(`${text}\n]`);
  return scanner.readList();
}

/** An input in a procedure header. Optional inputs carry a default expression. */
export interface InputSpec {
  readonly name: string;
  readonly defaultValue: LogoList | undefined;
}

export interface ProcedureSource {
  readonly name: string;
  readonly inputs: readonly InputSpec[];
  /** Body lines, without `to` and `end`. */
  readonly lines: readonly string[];
}

export interface SplitSource {
  readonly definitions: readonly ProcedureSource[];
  /** The text outside every `to ... end` block, with line breaks kept. */
  readonly program: string;
}

const firstWord = (line: string): string => line.trim().split(/\s+/, 1)[0]!.toLowerCase();

/**
 * Separates `to ... end` blocks from the rest of a source text. `to` and
 * `end` are the active language's words and must start their lines.
 */
export function splitDefinitions(source: string, toWord: string, endWord: string): SplitSource {
  const to = toWord.toLowerCase();
  const end = endWord.toLowerCase();
  const definitions: ProcedureSource[] = [];
  const program: string[] = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (firstWord(line) !== to) {
      program.push(line);
      continue;
    }
    const header = line.trim().slice(line.trim().split(/\s+/, 1)[0]!.length);
    const body: string[] = [];
    let closed = false;
    for (i++; i < lines.length; i++) {
      if (firstWord(lines[i]!) === end) {
        closed = true;
        break;
      }
      body.push(lines[i]!);
    }
    if (!closed) throw new LogoError('error.syntax', `${toWord} ${header.trim()}`);
    definitions.push(parseHeader(header, body));
    program.push('');
  }
  return { definitions, program: program.join('\n') };
}

/** Reads `name :a :b [:c 10]` after the word `to`. */
export function parseHeader(header: string, lines: readonly string[]): ProcedureSource {
  const tokens = tokenize(header);
  const nameToken = tokens[0];
  if (nameToken?.kind !== 'name') throw new LogoError('error.syntax', header.trim());
  const inputs: InputSpec[] = [];
  for (const token of tokens.slice(1)) {
    if (token.kind === 'variable') {
      inputs.push({ name: token.name, defaultValue: undefined });
    } else if (token.kind === 'list') {
      inputs.push(optionalInput(token.list, header));
    } else {
      throw new LogoError('error.syntax', header.trim());
    }
  }
  return { name: nameToken.text, inputs, lines };
}

/** An optional input written `[:c 10]` in a header, or `[c 10]` in a `define` list. */
export function optionalInput(list: LogoList, context: string): InputSpec {
  const first = list.items[0];
  if (typeof first !== 'string' || list.items.length < 2) throw new LogoError('error.syntax', context);
  return { name: stripColon(first).toLowerCase(), defaultValue: new LogoList(list.items.slice(1)) };
}

export const stripColon = (name: string): string => (name.startsWith(':') ? name.slice(1) : name);

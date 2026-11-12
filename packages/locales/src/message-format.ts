// SPDX-License-Identifier: Apache-2.0
/**
 * The part of ICU MessageFormat the interface text uses (section 10.1):
 * simple arguments `{name}`, `plural` with `#` and `=n` cases, and `select`.
 * Apostrophes quote as in ICU: `''` is one apostrophe, and an apostrophe
 * before `{`, `}` or `#` quotes up to the next lone apostrophe. Any other
 * apostrophe, and the typographic one, is plain text.
 *
 * The application and the translation checks use this same code, so a
 * message the checks accept is one the application can show.
 */

export type MessagePart =
  | string
  | { readonly kind: 'argument'; readonly name: string }
  | { readonly kind: 'pound' }
  | { readonly kind: 'plural' | 'select'; readonly name: string; readonly cases: Readonly<Record<string, readonly MessagePart[]>> };

export type Message = readonly MessagePart[];

export class MessageSyntaxError extends Error {}

const PLURAL_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

class Parser {
  private index = 0;

  constructor(private readonly text: string) {}

  parse(): Message {
    const parts = this.parts(false, false);
    if (this.index < this.text.length) this.fail('unexpected }');
    return parts;
  }

  private fail(problem: string): never {
    throw new MessageSyntaxError(`${problem} at position ${this.index} in "${this.text}"`);
  }

  /** Text and arguments up to a closing brace (inside a case) or the end. */
  private parts(inCase: boolean, inPlural: boolean): MessagePart[] {
    const parts: MessagePart[] = [];
    let literal = '';
    const flush = (): void => {
      if (literal !== '') parts.push(literal);
      literal = '';
    };
    while (this.index < this.text.length) {
      const char = this.text[this.index]!;
      if (char === "'") {
        literal += this.quoted(inPlural);
        continue;
      }
      // `{{prim:turtle.forward}}` names a command (section 10.4); it is text here, replaced by the translator.
      if (char === '{' && this.text.startsWith('{{prim:', this.index)) {
        const end = this.text.indexOf('}}', this.index);
        if (end < 0) this.fail('unclosed command placeholder');
        literal += this.text.slice(this.index, end + 2);
        this.index = end + 2;
        continue;
      }
      if (char === '{') {
        flush();
        parts.push(this.argument());
        continue;
      }
      if (char === '}') {
        if (!inCase) this.fail('unexpected }');
        break;
      }
      if (char === '#' && inPlural) {
        flush();
        parts.push({ kind: 'pound' });
        this.index++;
        continue;
      }
      literal += char;
      this.index++;
    }
    flush();
    return parts;
  }

  private quoted(inPlural: boolean): string {
    const next = this.text[this.index + 1];
    if (next === "'") {
      this.index += 2;
      return "'";
    }
    if (next === '{' || next === '}' || (next === '#' && inPlural)) {
      const end = this.text.indexOf("'", this.index + 1);
      if (end < 0) this.fail('unclosed quote');
      const content = this.text.slice(this.index + 1, end);
      this.index = end + 1;
      return content;
    }
    this.index++;
    return "'";
  }

  private skipSpace(): void {
    while (/\s/.test(this.text[this.index] ?? '')) this.index++;
  }

  private word(): string {
    this.skipSpace();
    const match = /^[^\s{},#']+/.exec(this.text.slice(this.index));
    if (!match) this.fail('expected a name');
    this.index += match[0].length;
    this.skipSpace();
    return match[0];
  }

  private expect(char: string): void {
    if (this.text[this.index] !== char) this.fail(`expected ${char}`);
    this.index++;
  }

  private argument(): MessagePart {
    this.expect('{');
    const name = this.word();
    if (this.text[this.index] === '}') {
      this.index++;
      return { kind: 'argument', name };
    }
    this.expect(',');
    const kind = this.word();
    if (kind !== 'plural' && kind !== 'select') this.fail(`unsupported argument type ${kind}`);
    this.expect(',');
    const cases: Record<string, MessagePart[]> = {};
    this.skipSpace();
    while (this.text[this.index] !== '}') {
      if (this.index >= this.text.length) this.fail('unclosed argument');
      const key = this.word();
      if (kind === 'plural' && !PLURAL_CATEGORIES.has(key) && !/^=\d+$/.test(key)) this.fail(`unknown plural case ${key}`);
      if (key in cases) this.fail(`repeated case ${key}`);
      this.expect('{');
      cases[key] = this.parts(true, kind === 'plural');
      this.expect('}');
      this.skipSpace();
    }
    this.index++;
    if (!('other' in cases)) this.fail(`${kind} needs an "other" case`);
    return { kind, name, cases };
  }
}

export function parseMessage(text: string): Message {
  return new Parser(text).parse();
}

export type MessageValues = Readonly<Record<string, string | number>>;

/** Formats a parsed message. Missing arguments show as their names in braces, so they are easy to spot. */
export function formatMessage(message: Message, values: MessageValues, locale: string, plurals = new Intl.PluralRules(locale)): string {
  const numbers = new Intl.NumberFormat(locale);
  const format = (parts: readonly MessagePart[], pound: number | undefined): string => {
    let out = '';
    for (const part of parts) {
      if (typeof part === 'string') {
        out += part;
      } else if (part.kind === 'argument') {
        const value = values[part.name];
        out += value === undefined ? `{${part.name}}` : typeof value === 'number' ? numbers.format(value) : value;
      } else if (part.kind === 'pound') {
        out += pound === undefined ? '#' : numbers.format(pound);
      } else if (part.kind === 'plural') {
        const value = Number(values[part.name] ?? 0);
        const chosen = part.cases[`=${value}`] ?? part.cases[plurals.select(value)] ?? part.cases.other!;
        out += format(chosen, value);
      } else {
        const chosen = part.cases[String(values[part.name])] ?? part.cases.other!;
        out += format(chosen, pound);
      }
    }
    return out;
  };
  return format(message, undefined);
}

/** The argument names a message uses, for checking that a translation keeps them. */
export function argumentNames(message: Message): Set<string> {
  const names = new Set<string>();
  const visit = (parts: readonly MessagePart[]): void => {
    for (const part of parts) {
      if (typeof part === 'string' || part.kind === 'pound') continue;
      names.add(part.name);
      if (part.kind !== 'argument') for (const inner of Object.values(part.cases)) visit(inner);
    }
  };
  visit(message);
  return names;
}

/** The plural categories a message's plural arguments cover, by argument name. */
export function pluralCases(message: Message): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const visit = (parts: readonly MessagePart[]): void => {
    for (const part of parts) {
      if (typeof part === 'string' || part.kind === 'pound' || part.kind === 'argument') continue;
      if (part.kind === 'plural') {
        const cases = found.get(part.name) ?? new Set<string>();
        for (const key of Object.keys(part.cases)) cases.add(key);
        found.set(part.name, cases);
      }
      for (const inner of Object.values(part.cases)) visit(inner);
    }
  };
  visit(message);
  return found;
}

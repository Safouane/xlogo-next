// SPDX-License-Identifier: Apache-2.0
import { LogoError } from './errors';
import { LogoList, type Value } from './values';

/**
 * Milestone-one reader. It covers the tokens the stack proof needs. Backslash
 * escapes and the exact number spelling rules arrive with the core language.
 */
export type Token =
  | { kind: 'number'; value: number; text: string }
  | { kind: 'word'; value: string }
  | { kind: 'variable'; value: string }
  | { kind: 'name'; value: string; text: string }
  | { kind: 'operator'; value: string }
  | { kind: 'list'; list: LogoList }
  | { kind: '(' | ')' }
  | { kind: '[' | ']' };

const WHITESPACE = /\s/;
const DELIMITERS = new Set(['[', ']', '(', ')', '+', '-', '*', '/', '=', '<', '>', '&', '|', '#']);
const NUMBER = /^\d+(\.\d*)?([eE]\d+)?$|^\.\d+([eE]\d+)?$/;

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  const readUntilDelimiter = (start: number): number => {
    let end = start;
    while (end < source.length) {
      const c = source.charAt(end);
      if (WHITESPACE.test(c) || DELIMITERS.has(c)) break;
      end++;
    }
    return end;
  };

  while (i < source.length) {
    const c = source.charAt(i);
    if (WHITESPACE.test(c)) {
      i++;
    } else if (c === '#') {
      while (i < source.length && source.charAt(i) !== '\n') i++;
    } else if (c === '[' || c === ']' || c === '(' || c === ')') {
      tokens.push({ kind: c });
      i++;
    } else if ((c === '<' || c === '>') && source.charAt(i + 1) === '=') {
      tokens.push({ kind: 'operator', value: `${c}=` });
      i += 2;
    } else if (DELIMITERS.has(c)) {
      tokens.push({ kind: 'operator', value: c });
      i++;
    } else if (c === '"') {
      const end = readUntilDelimiter(i + 1);
      tokens.push({ kind: 'word', value: source.slice(i + 1, end) });
      i = end;
    } else if (c === ':') {
      const end = readUntilDelimiter(i + 1);
      tokens.push({ kind: 'variable', value: source.slice(i + 1, end).toLowerCase() });
      i = end;
    } else {
      const end = readUntilDelimiter(i);
      const text = source.slice(i, end);
      if (NUMBER.test(text)) tokens.push({ kind: 'number', value: Number(text), text });
      else tokens.push({ kind: 'name', value: text.toLowerCase(), text });
      i = end;
    }
  }
  return tokens;
}

function itemFor(token: Exclude<Token, { kind: '[' | ']' }>): Value {
  switch (token.kind) {
    case 'number':
      return token.value;
    case 'word':
      return `"${token.value}`;
    case 'variable':
      return `:${token.value}`;
    case 'name':
      return token.text;
    case 'operator':
      return token.value;
    case 'list':
      return token.list;
    case '(':
    case ')':
      return token.kind;
  }
}

/**
 * Replaces each bracketed group with one list token, in a single pass with an
 * explicit stack, so that deep nesting costs neither stack nor repeated work.
 */
export function groupLists(tokens: readonly Token[]): Token[] {
  const open: Token[][] = [];
  let current: Token[] = [];
  for (const token of tokens) {
    if (token.kind === '[') {
      open.push(current);
      current = [];
    } else if (token.kind === ']') {
      const parent = open.pop();
      if (!parent) throw new LogoError('error.syntax', 'unexpected ]');
      const body = current;
      const items = body.map((entry) => itemFor(entry as Exclude<Token, { kind: '[' | ']' }>));
      parent.push({ kind: 'list', list: new LogoList(items, body) });
      current = parent;
    } else {
      current.push(token);
    }
  }
  if (open.length > 0) throw new LogoError('error.syntax', 'missing ]');
  return current;
}

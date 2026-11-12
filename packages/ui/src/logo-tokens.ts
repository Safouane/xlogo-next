// SPDX-License-Identifier: Apache-2.0

/** What a piece of Logo text is, for colouring (sections 7.1 and 7.2). */
export type TokenKind = 'space' | 'comment' | 'word' | 'variable' | 'number' | 'bracket' | 'operator' | 'command' | 'procedure' | 'text';

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

const DELIMITERS = '\\s\\[\\]()+\\-*/=<>&|#';
const RULES: readonly [TokenKind, RegExp][] = [
  ['space', /^\s+/],
  ['comment', /^#.*/],
  ['word', new RegExp(`^"[^${DELIMITERS}]*`)],
  ['variable', new RegExp(`^:[^${DELIMITERS}]*`)],
  ['number', /^\d+(?:\.\d*)?/],
  ['bracket', /^[[\]()]/],
  ['operator', /^[+\-*/=<>&|]/],
];
const NAME = new RegExp(`^[^${DELIMITERS}]+`);

/**
 * Splits Logo text into coloured pieces. Command and procedure names are
 * matched without regard to case, as Logo does.
 */
export function tokenize(text: string, commands: ReadonlySet<string>, procedures: ReadonlySet<string>): Token[] {
  const tokens: Token[] = [];
  let rest = text;
  while (rest.length > 0) {
    let matched: Token | undefined;
    for (const [kind, rule] of RULES) {
      const found = rule.exec(rest);
      if (found) {
        matched = { kind, text: found[0] };
        break;
      }
    }
    if (!matched) {
      const name = NAME.exec(rest)?.[0] ?? rest[0]!;
      const lower = name.toLowerCase();
      matched = { kind: commands.has(lower) ? 'command' : procedures.has(lower) ? 'procedure' : 'text', text: name };
    }
    tokens.push(matched);
    rest = rest.slice(matched.text.length);
  }
  return tokens;
}

/** The first token of a text, for an editor that colours a line piece by piece. */
export function firstToken(text: string, commands: ReadonlySet<string>, procedures: ReadonlySet<string>): Token {
  for (const [kind, rule] of RULES) {
    const found = rule.exec(text);
    if (found) return { kind, text: found[0] };
  }
  const name = NAME.exec(text)?.[0] ?? text[0] ?? '';
  const lower = name.toLowerCase();
  return { kind: commands.has(lower) ? 'command' : procedures.has(lower) ? 'procedure' : 'text', text: name };
}

/** The name being typed before the caret, for completion. */
export function wordBefore(text: string, caret: number): { start: number; prefix: string } {
  const before = text.slice(0, caret);
  const match = new RegExp(`[^${DELIMITERS}"':]*$`).exec(before);
  const prefix = match?.[0] ?? '';
  const start = caret - prefix.length;
  // After : or " the text is a variable name or a quoted word, not a command.
  if (start > 0 && (before[start - 1] === ':' || before[start - 1] === '"')) return { start: caret, prefix: '' };
  return { start, prefix };
}

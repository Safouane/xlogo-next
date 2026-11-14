// SPDX-License-Identifier: Apache-2.0
import type { Language, LanguageWords } from './build';

/**
 * The Code Translator (section 10.3): converts a program between any two of
 * the ten languages. Command names go through the two captured tables;
 * procedure names, variables, numbers and comments stay as they are. The
 * words of `language-words.json` are translated too: `to` and `end`, true
 * and false, quoted style names, and the main-command label of a `.lgo` file.
 * Note names are translated only in a list written right after `sequence`
 * (6.15), so that `print [la mer]` keeps its words.
 *
 * A full name becomes the target's full name and an abbreviation its
 * shortest name, so `forward` and `fd` stay recognisably long or short.
 */

const DELIMITER = /[\s[\]()+\-*/=<>&|#]/;

interface Mapping {
  /** Lower-case source name to target name. */
  readonly names: Map<string, string>;
  /** Lower-case source word to target word, for quoted words and bare true and false. */
  readonly quoted: Map<string, string>;
  /** Lower-case source note name to target note name. */
  readonly notes: Map<string, string>;
  /** The source language's names for `sequence`, in lower case. */
  readonly sequenceNames: ReadonlySet<string>;
  readonly from: LanguageWords;
  readonly to: LanguageWords;
}

/** Names that two commands share in a language (C18): a translation avoids them when it can. */
function sharedNames(language: Language): Set<string> {
  const seen = new Map<string, number>();
  for (const names of Object.values(language.names)) for (const name of names) seen.set(name.toLowerCase(), (seen.get(name.toLowerCase()) ?? 0) + 1);
  return new Set([...seen].filter(([, count]) => count > 1).map(([name]) => name));
}

function buildMapping(from: Language, to: Language): Mapping {
  const names = new Map<string, string>();
  const shared = sharedNames(to);
  for (const [key, sourceNames] of Object.entries(from.names)) {
    const allTargets = to.names[key];
    if (!allTargets || allTargets.length === 0) continue;
    const unshared = allTargets.filter((name) => !shared.has(name.toLowerCase()));
    const targetNames = unshared.length > 0 ? unshared : allTargets;
    const longestSource = Math.max(...sourceNames.map((name) => name.length));
    const longestTarget = targetNames.reduce((a, b) => (b.length > a.length ? b : a));
    const shortestTarget = targetNames.reduce((a, b) => (b.length < a.length ? b : a));
    for (const name of sourceNames) {
      // Names shared by two commands (C18) keep the first command's translation.
      const lower = name.toLowerCase();
      if (!names.has(lower)) names.set(lower, name.length === longestSource ? longestTarget : shortestTarget);
    }
  }
  names.set(from.words.to.toLowerCase(), to.words.to);
  names.set(from.words.end.toLowerCase(), to.words.end);
  const quoted = new Map<string, string>();
  quoted.set(from.words.true.toLowerCase(), to.words.true);
  quoted.set(from.words.false.toLowerCase(), to.words.false);
  for (const [key, styleName] of Object.entries(from.words.styles)) {
    const target = to.words.styles[key];
    if (target) quoted.set(styleName.toLowerCase(), target);
  }
  const notes = new Map<string, string>();
  for (const [key, noteName] of Object.entries(from.words.notes)) {
    const target = to.words.notes[key];
    if (target) notes.set(noteName.toLowerCase(), target);
  }
  const sequenceNames = new Set((from.names.sequence ?? []).map((name) => name.toLowerCase()));
  return { names, quoted, notes, sequenceNames, from: from.words, to: to.words };
}

/** The names a program defines with `to`, which keep their spelling. */
function definedProcedures(text: string, toWord: string): Set<string> {
  const defined = new Set<string>();
  const pattern = new RegExp(`(?:^|\\n)\\s*${toWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+([^\\s[\\]():]+)`, 'gi');
  for (const match of text.matchAll(pattern)) defined.add(match[1]!.toLowerCase());
  return defined;
}

function translateComment(comment: string, mapping: Mapping): string {
  const body = comment.slice(1).trimStart();
  if (!body.toLowerCase().startsWith(mapping.from.mainCommandLabel.toLowerCase())) return comment;
  const command = body.slice(mapping.from.mainCommandLabel.length);
  return `# ${mapping.to.mainCommandLabel}${translateCode(command, mapping, new Set())}`;
}

function translateCode(text: string, mapping: Mapping, procedures: ReadonlySet<string>): string {
  let out = '';
  let index = 0;
  /** Just after a `sequence` name, waiting for its list; then inside that list. */
  let afterSequence = false;
  let inNotes = false;
  while (index < text.length) {
    const char = text[index]!;
    if (inNotes) {
      if (char === ']') inNotes = false;
      if (DELIMITER.test(char)) {
        out += char;
        index++;
        continue;
      }
      let end = index + 1;
      while (end < text.length && !DELIMITER.test(text[end]!)) end++;
      const word = text.slice(index, end);
      out += mapping.notes.get(word.toLowerCase()) ?? word;
      index = end;
      continue;
    }
    if (afterSequence && char === '[') {
      afterSequence = false;
      inNotes = true;
      out += char;
      index++;
      continue;
    }
    if (!/\s/.test(char)) afterSequence = false;
    if (char === '#') {
      const end = text.indexOf('\n', index);
      const comment = text.slice(index, end < 0 ? text.length : end);
      out += translateComment(comment, mapping);
      index += comment.length;
      continue;
    }
    if (DELIMITER.test(char)) {
      out += char;
      index++;
      continue;
    }
    let end = index + 1;
    while (end < text.length && !DELIMITER.test(text[end]!)) end++;
    const word = text.slice(index, end);
    out += translateWord(word, mapping, procedures);
    afterSequence = mapping.sequenceNames.has(word.toLowerCase()) && !procedures.has(word.toLowerCase());
    index = end;
  }
  return out;
}

function translateWord(word: string, mapping: Mapping, procedures: ReadonlySet<string>): string {
  if (word.startsWith(':')) return word;
  if (word.startsWith('"')) {
    const target = mapping.quoted.get(word.slice(1).toLowerCase());
    return target ? `"${target}` : word;
  }
  const lower = word.toLowerCase();
  if (procedures.has(lower)) return word;
  return mapping.names.get(lower) ?? mapping.quoted.get(lower) ?? word;
}

export function translateProgram(text: string, from: Language, to: Language): string {
  if (from.code === to.code) return text;
  const mapping = buildMapping(from, to);
  return translateCode(text, mapping, definedProcedures(text, from.words.to));
}

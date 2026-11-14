// SPDX-License-Identifier: Apache-2.0
/**
 * Translates the manual's prose (section 10.4, step 3 of the manual plan),
 * section by section:
 *
 *   pnpm translate:manual [--languages fr,de] [--pilot] [--redo id1,id2] [--dry-run]
 *
 * For each language it:
 *   1. finds the sections whose English is new or changed since they were
 *      last translated, by hash;
 *   2. translates them in batches, with the interface's glossary, its house
 *      style, and what each {{...}} token shows in that language, then
 *      checks every result (one translation per segment, tokens and links
 *      kept, Markdown balanced, no English left in Arabic or Greek) and asks
 *      once more for any that fail;
 *   3. back-translates the results, gives the model one chance to correct
 *      what that flags, and records what is still flagged;
 *   4. writes `docs/manual/translations/<language>.json`.
 *
 * Logo samples are not sent: the Code Translator converts them when
 * `pnpm manual` builds the manual, which must run afterwards. A section that
 * fails its checks twice stays English, and its page says so.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { languageCodes, type LanguageCode, languageFor } from '../../packages/locales/src/all';
import { translateProgram } from '../../packages/locales/src/code-translator';
import type { Placeholder } from '../../packages/locales/src/manual';
import { readPages, type ReferenceSource, resolvePlaceholder } from '../../packages/locales/src/manual-build';
import {
  checkSection,
  KEPT_NAMES,
  type ManualTranslation,
  pageSections,
  referenceSection,
  type Section,
  sectionHash,
} from '../../packages/locales/src/manual-sections';
import { isRealNote } from '../../packages/locales/src/translation-notes';
import { checkModel, generate, glossary, LANGUAGE_NAMES, model, options, readJson, root, uiFolder, writeJson } from './common';

/**
 * 1: the first manual prompt. 2: articles agree with labels. 3: labels sent
 * as their words in ⟦ ⟧. 4: the segment count per section, no English in
 * brackets, labels kept whole in languages with cases, no added tokens.
 */
const PROMPT_VERSION = 4;
/** About this many English words go in one request. */
const BATCH_WORDS = 900;

const { option, flag } = options();
const dryRun = flag('dry-run');
/** `--pilot`: the first two lessons and the first reference group only. */
const pilot = flag('pilot');
const redo = new Set(option('redo')?.split(',') ?? []);
const targets = (option('languages')?.split(',') ?? languageCodes.filter((code) => code !== 'en')) as LanguageCode[];
/** Languages translated at the same time. */
const parallel = Number(option('parallel') ?? 3);

const docs = join(root, 'docs/manual');
const english = languageFor('en');

function allSections(): Section[] {
  const folder = join(docs, 'en');
  const pages = readPages(readdirSync(folder).filter((name) => name.endsWith('.md')).map((name) => readFileSync(join(folder, name), 'utf8')));
  const reference = JSON.parse(readFileSync(join(docs, 'reference.json'), 'utf8')) as ReferenceSource;
  const lessons = pilot ? pages.slice(0, 2) : pages;
  const groups = pilot ? reference.groups.slice(0, 1) : reference.groups;
  return [...lessons.flatMap(pageSections), ...groups.map(referenceSection)];
}

const words = (section: Section): number => section.segments.reduce((sum, segment) => sum + segment.text.split(/\s+/).length, 0);

/** Sections in batches of about BATCH_WORDS English words, in reading order. */
function batches(sections: readonly Section[]): Section[][] {
  const result: Section[][] = [];
  let current: Section[] = [];
  let size = 0;
  for (const section of sections) {
    if (current.length > 0 && size + words(section) > BATCH_WORDS) {
      result.push(current);
      current = [];
      size = 0;
    }
    current.push(section);
    size += words(section);
  }
  if (current.length > 0) result.push(current);
  return result;
}

/** The glossary as the interface translated it, with its corrections, so the manual uses the same words. */
function termsFor(language: LanguageCode): Record<string, string> {
  const state = readJson<{ glossary?: Record<string, string> }>(join(uiFolder, 'translation-state', `${language}.json`), {});
  const overrides = readJson<Record<string, string>>(join(uiFolder, 'overrides', `${language}.json`), {});
  const terms = { ...(state.glossary ?? {}) };
  for (const term of Object.keys(glossary.terms)) if (overrides[`glossary:${term}`]) terms[term] = overrides[`glossary:${term}`]!;
  return terms;
}

/** The command name or Logo word each token of a section shows in the language. */
function tokenMeanings(section: Section, language: LanguageCode): Record<string, string> {
  const target = languageFor(language);
  const meanings: Record<string, string> = {};
  for (const segment of section.segments) {
    for (const [token, kind, name] of segment.text.matchAll(/\{\{(prim|short|word):([^}]+)\}\}/g)) {
      meanings[token] = `${resolvePlaceholder({ kind: kind as Placeholder['kind'], name: name! }, target)} (${kind === 'word' ? 'a Logo word' : 'a command name'}, in a code font)`;
    }
  }
  return meanings;
}

const UI_TOKEN = /\{\{ui:([^}]+)\}\}/g;
const labelOf = (key: string, language: LanguageCode): string => resolvePlaceholder({ kind: 'ui', name: key }, languageFor(language));

/**
 * A segment as the model sees it: each interface label as its own words in
 * the language, between ⟦ ⟧, so the sentence around it can agree with it.
 * A bare token hides the label's gender: "Le ⟦Référence des commandes⟧"
 * came back twice in the French pilot.
 */
const withLabels = (text: string, language: LanguageCode): string => text.replace(UI_TOKEN, (_token, key: string) => `⟦${labelOf(key, language)}⟧`);

/**
 * An answer with each ⟦label⟧ turned back into the English segment's token
 * that shows it, in order. A label that matches none stays, and the answer
 * then fails its checks.
 */
function fromLabels(section: Section, answer: unknown, language: LanguageCode): { segments: unknown; problems: string[] } {
  if (!Array.isArray(answer)) return { segments: answer, problems: [] };
  const problems: string[] = [];
  const segments = answer.map((text: unknown, index) => {
    const english = section.segments[index];
    if (typeof text !== 'string' || !english) return text;
    const pending = [...english.text.matchAll(UI_TOKEN)].map(([token, key]) => ({ token, label: labelOf(key!, language) }));
    const restored = text.replace(/⟦([^⟧]*)⟧/g, (whole, label: string) => {
      const at = pending.findIndex((entry) => entry.label === label.trim());
      return at < 0 ? whole : pending.splice(at, 1)[0]!.token;
    });
    if (/[⟦⟧]/.test(restored)) problems.push(`segment ${index + 1}: an interface label in ⟦ ⟧ was changed; copy each one exactly`);
    return boldLabels(restored, english.text);
  });
  return { segments, problems };
}

/** The interface tokens inside **bold** in a text, one entry per occurrence. */
const boldTokens = (text: string): string[] => [...text.matchAll(/\*\*(.+?)\*\*/g)].flatMap(([, inside]) => inside!.match(UI_TOKEN) ?? []);

/**
 * Labels are bold in the guide, and models often drop the marks around
 * ⟦label⟧ (most languages did in the full run). A label bold in the English
 * but not in the translation is made bold again.
 */
function boldLabels(text: string, english: string): string {
  const missing = boldTokens(english);
  for (const token of boldTokens(text)) {
    const at = missing.indexOf(token);
    if (at >= 0) missing.splice(at, 1);
  }
  let result = text;
  for (const token of missing) {
    // The first occurrence of that token not already inside a bold span.
    const spans = [...result.matchAll(/\*\*(.+?)\*\*/g)].map((match) => [match.index, match.index + match[0].length] as const);
    let from = 0;
    for (let at = result.indexOf(token, from); at >= 0; at = result.indexOf(token, from)) {
      if (!spans.some(([start, end]) => at > start && at < end)) {
        result = `${result.slice(0, at)}**${token}**${result.slice(at + token.length)}`;
        break;
      }
      from = at + token.length;
    }
  }
  return result;
}

/** The checks of a section's answer, after its labels are turned back into tokens. */
function checkAnswer(language: LanguageCode, section: Section, answer: unknown): { segments: unknown; problems: string[] } {
  const { segments, problems } = fromLabels(section, answer, language);
  return { segments, problems: [...problems, ...checkSection(language, section, segments)] };
}

/** The Logo code each {{code:N}} of a segment stands for, in the language. */
function codeMeanings(codes: readonly string[], language: LanguageCode): Record<string, string> | undefined {
  if (codes.length === 0) return undefined;
  const target = languageFor(language);
  return Object.fromEntries(codes.map((code, index) => [`{{code:${index + 1}}}`, translateProgram(code, english, target)]));
}

const systemFor = (language: LanguageCode, terms: Record<string, string>): string =>
  [
    `You translate the user manual of XLogo-Next, an educational Logo programming environment, from English into ${LANGUAGE_NAMES[language]}.`,
    'Its readers are school pupils of about 10 and their teachers. Write as a friendly teacher would: plain, short, natural sentences that a 10-year-old understands, never a word-for-word copy of the English.',
    'Speak to the pupil directly, in the informal singular wherever the language has that choice, the same way in every section.',
    'The manual comes in sections. Each section is a list of segments: a title, a heading, a paragraph, a list item, a reference group title, or the description of one Logo command.',
    'Rules:',
    '- Give exactly one translation per segment, in the same order: as many strings as the section\'s segmentCount. Never merge, split, drop or add segments, even when two are short or follow on from each other.',
    '- Translate every segment, titles and headings included. Never leave English words in, and never add the English in brackets or parentheses after a translation.',
    '- Keep every {{...}} token exactly as written, as many times as in the English, and never translate inside the braces. The tokens list says which command name each one shows; use the token in its place, without adding words that describe it.',
    `- Text between ⟦ and ⟧ is the name of a menu, button or field of the interface, already in ${LANGUAGE_NAMES[language]}. Copy each one exactly, with its brackets, as many times as in the English, and build the sentence around it: articles, prepositions and agreement must fit those words (their gender and number), not the English. Never change a letter inside the brackets, not even to inflect it; where the grammar would need another form, name it with a word such as "the menu", "the button" or "the setting" before it, so the label keeps its own form.`,
    '- Use only the {{...}} tokens and ⟦labels⟧ of the English segment, never ones it does not have.',
    '- {{code:N}} is a piece of Logo code shown in a code font. It is not translated by you.',
    '- Keep Markdown as in the English: **bold** and *italic* around the same words, and links written [text](#page): translate the text, keep (#page) exactly.',
    '- A command description may name the command\'s inputs, such as n, list or word; those names stay exactly as they are.',
    `- Never translate these names: ${[...new Set([...glossary.keep, ...KEPT_NAMES])].join(', ')}.`,
    '- Use the glossary translations wherever the term appears, inflected as the grammar requires. Correct grammar always comes first.',
    '- One segment is one line: no line breaks.',
    language === 'ar' ? '- Use Arabic script only, apart from tokens, input names and the names that must stay as they are.' : '',
    language === 'el' ? '- Use Greek script only, apart from tokens, input names and the names that must stay as they are.' : '',
    glossary.style[language] ? `- House style of the interface, which the manual follows: ${glossary.style[language]}` : '',
    `Glossary for this language:\n${JSON.stringify(terms, null, 2)}`,
    'Answer with JSON only: an object mapping each section id to the list of its translated segments.',
  ]
    .filter(Boolean)
    .join('\n');

function requestFor(sections: readonly Section[], language: LanguageCode, problems?: Map<string, string[]>): string {
  const items = sections.map((section) => ({
    id: section.id,
    // A reference group's own title is its first segment, to translate; given as the page too, it was taken for a name and left in English.
    page: section.id.startsWith('reference/') ? 'Command reference' : section.title,
    segmentCount: section.segments.length,
    segments: section.segments.map((segment) => {
      const code = codeMeanings(segment.codes, language);
      return { kind: segment.kind, english: withLabels(segment.text, language), ...(code ? { code } : {}), ...(segment.inputs ? { inputNames: segment.inputs } : {}) };
    }),
    tokens: tokenMeanings(section, language),
    ...(problems?.get(section.id) ? { problemsWithPreviousAttempt: problems.get(section.id) } : {}),
  }));
  return `Translate each section.\n${JSON.stringify(items, null, 2)}`;
}

async function backTranslate(language: LanguageCode, sections: readonly Section[], results: Record<string, string[]>): Promise<Record<string, string>> {
  const items = sections
    .filter((section) => results[section.id])
    .map((section) => ({
      id: section.id,
      english: section.segments.map((segment) => withLabels(segment.text, language)),
      translation: results[section.id]!.map((text) => withLabels(text, language)),
      tokens: tokenMeanings(section, language),
    }));
  if (items.length === 0) return {};
  const prompt = [
    `Each item is a section of a user manual for school pupils: its English segments and their ${LANGUAGE_NAMES[language]} translation. Tokens in {{...}} braces are placeholders and stay as they are; the tokens list says which command name each shows. Text in ⟦ ⟧ is an interface label, in ${LANGUAGE_NAMES[language]} in both.`,
    'Translate the translation back into English, literally, and decide whether each section keeps the meaning of the English. Small changes of wording are fine, and so is simpler wording for children; a change of meaning, a missing part or an added part is not.',
    'Report grammar mistakes too, such as an article or agreement that does not fit a ⟦label⟧ (its gender or number).',
    'Answer with a JSON object mapping the id of each section whose meaning changed to a short explanation in English, naming the segment. Answer {} if every meaning is kept.',
    JSON.stringify(items, null, 2),
  ].join('\n');
  const notes = (await generate('You check translations of a user manual. Answer with JSON only.', prompt)) as Record<string, unknown>;
  // Only notes that say something: the model sometimes answers {} for a correct section.
  return Object.fromEntries(Object.entries(notes).filter((entry): entry is [string, string] => isRealNote(entry[1], undefined)));
}

/** Translates one batch, with one retry for failed checks and one correction round for flagged meaning. */
async function translateBatch(
  language: LanguageCode,
  system: string,
  sections: readonly Section[],
): Promise<{ results: Record<string, string[]>; meaning: Record<string, string>; failed: Map<string, string[]> }> {
  const byId = new Map(sections.map((section) => [section.id, section]));
  // Each answer is checked as it arrives, with its labels turned back into tokens.
  const answer: Record<string, unknown> = {};
  const problems = new Map<string, string[]>();
  const take = (reply: Record<string, unknown>, ids: readonly string[]): void => {
    for (const id of ids) {
      const { segments, problems: found } = checkAnswer(language, byId.get(id)!, reply[id]);
      answer[id] = segments;
      if (found.length > 0) problems.set(id, found);
      else problems.delete(id);
    }
  };
  take((await generate(system, requestFor(sections, language))) as Record<string, unknown>, [...byId.keys()]);
  if (problems.size > 0) {
    const retry = [...problems.keys()];
    take((await generate(system, requestFor(retry.map((id) => byId.get(id)!), language, problems))) as Record<string, unknown>, retry);
  }
  const results: Record<string, string[]> = {};
  for (const id of byId.keys()) if (!problems.has(id)) results[id] = answer[id] as string[];

  const meaning = await backTranslate(language, sections, results);
  const flagged = Object.keys(meaning).filter((id) => id in results);
  if (flagged.length > 0) {
    const review = new Map(flagged.map((id) => [id, [`Previous translation: ${JSON.stringify(results[id]!.map((text) => withLabels(text, language)))}`, `Reviewer: ${meaning[id]}`]]));
    const corrected = (await generate(system, requestFor(flagged.map((id) => byId.get(id)!), language, review))) as Record<string, unknown>;
    const passing: Record<string, string[]> = {};
    for (const id of flagged) {
      const { segments, problems: found } = checkAnswer(language, byId.get(id)!, corrected[id]);
      if (found.length === 0) passing[id] = segments as string[];
    }
    const recheck = await backTranslate(language, flagged.map((id) => byId.get(id)!), passing);
    for (const [id, segments] of Object.entries(passing)) {
      results[id] = segments;
      if (recheck[id]) meaning[id] = recheck[id]!;
      else delete meaning[id];
    }
  }
  return { results, meaning, failed: problems };
}

async function translateLanguage(language: LanguageCode): Promise<string> {
  const file = join(docs, 'translations', `${language}.json`);
  const state = readJson<ManualTranslation>(file, { model, promptVersion: PROMPT_VERSION, date: '', sections: {} });
  const sections = allSections();
  const todo = sections.filter((section) => state.sections[section.id]?.sourceHash !== sectionHash(section) || redo.has(section.id));
  if (dryRun) return `${language}: ${todo.length} of ${sections.length} section(s) to translate, ${todo.reduce((sum, section) => sum + words(section), 0)} English words`;

  const system = systemFor(language, termsFor(language));
  const failed: string[] = [];
  for (const batch of batches(todo)) {
    const { results, meaning, failed: problems } = await translateBatch(language, system, batch);
    for (const section of batch) {
      const segments = results[section.id];
      if (segments) state.sections[section.id] = { sourceHash: sectionHash(section), segments, ...(meaning[section.id] ? { meaningCheck: meaning[section.id] } : {}) };
    }
    for (const [id, list] of problems) failed.push(`  ${id}: ${list.join('; ')}`);
  }
  // Sections that no longer exist in English are dropped; a pilot keeps the others as they are.
  if (!pilot) {
    const current = new Set(sections.map((section) => section.id));
    for (const id of Object.keys(state.sections)) if (!current.has(id)) delete state.sections[id];
  }
  state.model = model;
  state.promptVersion = PROMPT_VERSION;
  state.date = new Date().toISOString().slice(0, 10);
  state.sections = Object.fromEntries(Object.entries(state.sections).sort(([a], [b]) => a.localeCompare(b)));
  writeJson(file, state);

  const usable = sections.filter((section) => state.sections[section.id]?.sourceHash === sectionHash(section)).length;
  const flagged = Object.entries(state.sections).filter(([, entry]) => entry.meaningCheck);
  return [
    `${language}: ${todo.length} section(s) translated, ${usable}/${sections.length} in use, ${flagged.length} flagged by back-translation`,
    ...flagged.map(([id, entry]) => `  ${id}: ${entry.meaningCheck}`),
    ...(failed.length > 0 ? [`${language}: left in English after two attempts:`, ...failed] : []),
  ].join('\n');
}

async function main(): Promise<void> {
  for (const language of targets) if (!languageCodes.includes(language) || language === 'en') throw new Error(`Unknown target language ${language}`);
  if (!dryRun) await checkModel();
  // A few languages at a time; each report prints when its language is done.
  const queue = [...targets];
  const worker = async (): Promise<void> => {
    for (let language = queue.shift(); language; language = queue.shift()) console.log(await translateLanguage(language));
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, targets.length)) }, worker));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

// SPDX-License-Identifier: Apache-2.0
/**
 * The translation pipeline of section 10.4. It runs at build time, never in
 * the application, and sends only project-written English text, its notes
 * and the glossary to the Gemini API.
 *
 *   pnpm translate [--languages fr,de] [--pilot] [--redo key1,key2] [--dry-run]
 *
 * For each language it:
 *   1. translates the glossary once and keeps it in the state file;
 *   2. finds the English strings that are new or changed since they were last
 *      translated, by hash of the text and its note;
 *   3. translates them in one request, then checks every result (placeholders,
 *      ICU and plural categories, length limits, no English left in Arabic or
 *      Greek, glossary terms) and asks once more for any that fail;
 *   4. back-translates the results and records any whose meaning changed;
 *   5. writes `packages/locales/ui/<language>.json`: the checked machine text,
 *      with the corrections of `ui/overrides/<language>.json` on top, which
 *      regeneration never touches.
 *
 * The key comes from GEMINI_API_KEY. The model is GEMINI_MODEL, or the
 * default below; the model, prompt version and date are recorded per language.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { languageCodes, type LanguageCode } from '../../packages/locales/src/build';
import { checkTranslation, keyContext, type TranslationProblem } from '../../packages/locales/src/ui-checks';
import { englishStrings, nativeLanguageNames, type UiKey } from '../../packages/locales/src/ui';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** 2: per-language style rules (French "tu"). */
const PROMPT_VERSION = 2;
const PILOT_SIZE = 50;
const API = 'https://generativelanguage.googleapis.com/v1beta';

const here = dirname(fileURLToPath(import.meta.url));
const uiFolder = join(here, '../../packages/locales/ui');
const stateFolder = join(uiFolder, 'translation-state');
const overridesFolder = join(uiFolder, 'overrides');
const glossary = JSON.parse(readFileSync(join(here, 'glossary.json'), 'utf8')) as {
  keep: string[];
  /** How each language addresses the user, and similar house-style rules. */
  style: Partial<Record<string, string>>;
  terms: Record<string, string>;
};

interface Entry {
  sourceHash: string;
  text: string;
  /** Set when the back-translation suggested a change of meaning. */
  meaningCheck?: string;
}

interface LanguageState {
  model: string;
  promptVersion: number;
  date: string;
  glossary: Record<string, string>;
  entries: Record<string, Entry>;
}

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const dryRun = args.includes('--dry-run');
const pilot = args.includes('--pilot');
/** `--redo key1,key2`: translate these keys again, even if their English has not changed. */
const redo = new Set(option('redo')?.split(',') ?? []);
const model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
const targets = (option('languages')?.split(',') ?? languageCodes.filter((code) => code !== 'en')) as LanguageCode[];

const LANGUAGE_NAMES: Readonly<Record<LanguageCode, string>> = {
  ar: 'Arabic (Modern Standard Arabic)',
  ca: 'Catalan',
  de: 'German',
  el: 'Greek',
  en: 'English',
  es: 'Spanish (neutral, for Spain and Latin America)',
  fr: 'French (France)',
  hu: 'Hungarian',
  it: 'Italian',
  'pt-BR': 'Brazilian Portuguese',
};

const hashOf = (key: UiKey): string =>
  createHash('sha256').update(`${englishStrings[key]}\n${keyContext(key).note ?? ''}\n${keyContext(key).max ?? ''}`).digest('hex').slice(0, 16);

function readJson<T>(file: string, fallback: T): T {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function generate(system: string, prompt: string): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set.');
  const response = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!response.ok) throw new Error(`Gemini API ${response.status}: ${(await response.text()).slice(0, 400)}`);
  const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  return JSON.parse(text);
}

async function checkModel(): Promise<void> {
  const response = await fetch(`${API}/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' } });
  if (!response.ok) throw new Error(`Model ${model} is not available (${response.status}). Set GEMINI_MODEL to a current model.`);
}

const systemFor = (language: LanguageCode): string =>
  [
    `You translate the interface of XLogo-Next, an educational Logo programming environment for school pupils, from English into ${LANGUAGE_NAMES[language]}.`,
    'Write natural, clear interface text a 10-year-old understands, in the conventions of desktop software in that language (as on Windows).',
    'Rules:',
    '- Keep every placeholder in braces exactly as written, such as {command} or {count}. Never translate the word inside braces.',
    '- Messages use ICU MessageFormat. Keep plural and select structures; translate only the text inside cases.',
    `- In a plural, give exactly these cases for this language: ${new Intl.PluralRules(language).resolvedOptions().pluralCategories.join(', ')}; keep any "=n" cases; use # for the number.`,
    '- Keep text in {{prim:...}} exactly as written.',
    `- Never translate these names: ${glossary.keep.join(', ')}.`,
    '- Respect each maximum length, in characters.',
    '- Use the glossary translations wherever the term appears, inflected and agreed as the grammar of the sentence requires. Correct grammar always comes first.',
    language === 'ar' ? '- Use Arabic script only, apart from the names that must stay as they are.' : '',
    language === 'el' ? '- Use Greek script only, apart from the names that must stay as they are.' : '',
    glossary.style[language] ? `- House style: ${glossary.style[language]}` : '',
    'Answer with JSON only.',
  ]
    .filter(Boolean)
    .join('\n');

async function translateGlossary(language: LanguageCode): Promise<Record<string, string>> {
  const prompt = `Translate each glossary term into ${LANGUAGE_NAMES[language]} as software interface terminology. Answer with a JSON object mapping each English term to its translation.\n\n${JSON.stringify(glossary.terms, null, 2)}`;
  return (await generate(systemFor(language), prompt)) as Record<string, string>;
}

/** Keys a note mentions, such as toolbar.play, with their current translation, so that wording stays consistent. */
function relatedTranslations(key: UiKey, current: Readonly<Record<string, string>>): Record<string, string> | undefined {
  const mentioned = (keyContext(key).note ?? '').match(/\b[a-z][a-zA-Z]*(?:\.[a-zA-Z]+)+\b/g) ?? [];
  const related = Object.fromEntries(mentioned.filter((name) => name in englishStrings && current[name]).map((name) => [name, current[name]!]));
  return Object.keys(related).length > 0 ? related : undefined;
}

function requestFor(
  keys: readonly UiKey[],
  terms: Record<string, string>,
  current: Readonly<Record<string, string>>,
  problems?: Map<string, string[]>,
): string {
  const items = keys.map((key) => {
    const related = relatedTranslations(key, current);
    return {
      key,
      english: englishStrings[key],
      note: keyContext(key).note,
      ...(keyContext(key).max === undefined ? {} : { maxLength: keyContext(key).max }),
      ...(related ? { existingTranslationsMentioned: related } : {}),
      ...(problems?.get(key) ? { problemsWithPreviousAttempt: problems.get(key) } : {}),
    };
  });
  return [
    'Glossary for this language:',
    JSON.stringify(terms, null, 2),
    '',
    'Translate each item. Answer with a JSON object mapping each key to its translation.',
    JSON.stringify(items, null, 2),
  ].join('\n');
}

/** Glossary terms whose English appears in the source but whose translation does not appear in the result. */
function glossaryProblems(key: UiKey, text: string, terms: Record<string, string>): string[] {
  const english = englishStrings[key].toLowerCase();
  const problems: string[] = [];
  for (const kept of glossary.keep) if (englishStrings[key].includes(kept) && !text.includes(kept)) problems.push(`must keep "${kept}" as it is`);
  for (const [term, translated] of Object.entries(terms)) {
    if (new RegExp(`\\b${term.toLowerCase()}\\b`).test(english) && translated && !text.toLowerCase().includes(translated.toLowerCase().split(' ')[0]!)) {
      problems.push(`could use the glossary term "${translated}" for "${term}", inflected as the grammar requires`);
    }
  }
  return problems;
}

/**
 * Problems with a batch of results. The checks of section 10.4 are hard: a
 * translation that fails them is not used. Glossary matches are advice only,
 * because languages that inflect nouns (Arabic, Greek, Hungarian, Italian…)
 * rarely use a term in exactly its glossary form; they go into the retry
 * request and the report.
 */
function problemsOf(
  language: LanguageCode,
  results: Record<string, string>,
  terms: Record<string, string>,
): { hard: Map<string, string[]>; all: Map<string, string[]> } {
  const hard = new Map<string, string[]>();
  const all = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, entry: TranslationProblem): void => {
    map.set(entry.key, [...(map.get(entry.key) ?? []), entry.problem]);
  };
  for (const entry of checkTranslation(language, results)) {
    add(hard, entry);
    add(all, entry);
  }
  for (const [key, text] of Object.entries(results)) for (const problem of glossaryProblems(key as UiKey, text, terms)) add(all, { key, problem });
  return { hard, all };
}

async function backTranslate(language: LanguageCode, results: Record<string, string>): Promise<Record<string, string>> {
  const items = Object.entries(results).map(([key, text]) => ({ key, english: englishStrings[key as UiKey], translation: text }));
  const prompt = [
    `Each item has an English interface text and its ${LANGUAGE_NAMES[language]} translation. Translate the translation back into English, literally,`,
    'and decide whether the meaning is the same as the English. Small changes of wording are fine; a change of meaning, a missing part or an added part is not.',
    'Plural cases that the target language\'s grammar needs (an ICU plural with more cases than English) are correct, not a change. Report grammar mistakes in the translation too.',
    'Answer with a JSON object mapping each key whose meaning changed to a short explanation in English. Answer {} if every meaning is kept.',
    JSON.stringify(items, null, 2),
  ].join('\n');
  return (await generate('You check translations of software interface text. Answer with JSON only.', prompt)) as Record<string, string>;
}

async function translateLanguage(language: LanguageCode): Promise<string> {
  const stateFile = join(stateFolder, `${language}.json`);
  const state = readJson<LanguageState>(stateFile, { model, promptVersion: PROMPT_VERSION, date: '', glossary: {}, entries: {} });
  const overrides = readJson<Record<string, string>>(join(overridesFolder, `${language}.json`), {});
  let keys = (Object.keys(englishStrings) as UiKey[]).filter((key) => state.entries[key]?.sourceHash !== hashOf(key));
  if (pilot) keys = keys.filter((key) => (Object.keys(englishStrings) as UiKey[]).indexOf(key) < PILOT_SIZE);
  for (const key of redo) if (key in englishStrings && !keys.includes(key as UiKey)) keys.push(key as UiKey);
  if (dryRun) return `${language}: ${keys.length} string(s) to translate${keys.length ? `: ${keys.join(', ')}` : ''}`;

  if (Object.keys(state.glossary).length === 0) state.glossary = await translateGlossary(language);
  const terms: Record<string, string> = { ...state.glossary };
  for (const term of Object.keys(glossary.terms)) if (overrides[`glossary:${term}`]) terms[term] = overrides[`glossary:${term}`]!;

  let results: Record<string, string> = {};
  if (keys.length > 0) {
    // The translations in use now, with corrections on top, for notes that refer to other strings.
    const current: Record<string, string> = { ...Object.fromEntries(Object.entries(state.entries).map(([key, entry]) => [key, entry.text])), ...overrides };
    results = (await generate(systemFor(language), requestFor(keys, terms, current))) as Record<string, string>;
    results = Object.fromEntries(Object.entries(results).filter(([key]) => keys.includes(key as UiKey)));
    let problems = problemsOf(language, results, terms);
    // Only failed checks are retried: retrying for glossary advice pushed terms in uninflected and made grammar worse (pilot, 2026-11-11).
    const retry = keys.filter((key) => problems.hard.has(key) || !(key in results));
    if (retry.length > 0) {
      const again = (await generate(systemFor(language), requestFor(retry, terms, current, problems.hard))) as Record<string, string>;
      for (const key of retry) if (typeof again[key] === 'string') results[key] = again[key]!;
      problems = problemsOf(language, results, terms);
    }
    for (const key of problems.hard.keys()) delete results[key];
    const advice = [...problems.all.entries()].filter(([key]) => !problems.hard.has(key));
    if (advice.length > 0) console.warn(`${language}: glossary advice (translations kept):\n${advice.map(([key, list]) => `  ${key}: ${list.join('; ')}`).join('\n')}`);
    let meaning = Object.keys(results).length > 0 ? await backTranslate(language, results) : {};
    // One correction round for what the back-translation flagged; a correction is kept only if it passes the checks and its own back-translation.
    const flagged = Object.keys(meaning).filter((key) => key in results);
    if (flagged.length > 0) {
      const review = new Map(flagged.map((key) => [key, [`Previous translation: ${results[key]}`, `Reviewer: ${meaning[key]}`]]));
      const corrected = (await generate(systemFor(language), requestFor(flagged as UiKey[], terms, current, review))) as Record<string, string>;
      const passing = Object.fromEntries(
        flagged.filter((key) => typeof corrected[key] === 'string' && checkTranslation(language, { [key]: corrected[key]! }).length === 0).map((key) => [key, corrected[key]!]),
      );
      const recheck = Object.keys(passing).length > 0 ? await backTranslate(language, passing) : {};
      for (const [key, text] of Object.entries(passing)) {
        results[key] = text;
        if (recheck[key]) meaning[key] = recheck[key]!;
        else meaning = Object.fromEntries(Object.entries(meaning).filter(([flaggedKey]) => flaggedKey !== key));
      }
    }
    for (const [key, text] of Object.entries(results)) {
      state.entries[key] = { sourceHash: hashOf(key as UiKey), text, ...(meaning[key] ? { meaningCheck: meaning[key] } : {}) };
    }
    const failed = [...problems.hard.entries()].map(([key, list]) => `  ${key}: ${list.join('; ')}`);
    if (failed.length > 0) console.warn(`${language}: left in English after two attempts:\n${failed.join('\n')}`);
  }
  // Entries for keys that no longer exist in English are dropped.
  for (const key of Object.keys(state.entries)) if (!(key in englishStrings)) delete state.entries[key];
  state.model = model;
  state.promptVersion = PROMPT_VERSION;
  state.date = new Date().toISOString().slice(0, 10);
  writeJson(stateFile, state);

  const output: Record<string, string> = {};
  for (const key of Object.keys(englishStrings)) {
    const text = overrides[key] ?? state.entries[key]?.text;
    if (text !== undefined) output[key] = text;
  }
  const finalProblems = checkTranslation(language, output);
  if (finalProblems.length > 0) throw new Error(`${language}: the output fails its checks: ${JSON.stringify(finalProblems)}`);
  writeJson(join(uiFolder, `${language}.json`), output);
  const flagged = Object.entries(state.entries).filter(([, entry]) => entry.meaningCheck);
  return `${language} (${nativeLanguageNames[language]}): ${keys.length} translated, ${Object.keys(output).length}/${Object.keys(englishStrings).length} in use, ${flagged.length} flagged by back-translation${flagged.length ? `:\n${flagged.map(([key, entry]) => `  ${key}: ${entry.meaningCheck}`).join('\n')}` : ''}`;
}

async function main(): Promise<void> {
  for (const language of targets) if (!languageCodes.includes(language) || language === 'en') throw new Error(`Unknown target language ${language}`);
  if (!dryRun) await checkModel();
  for (const language of targets) console.log(await translateLanguage(language));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

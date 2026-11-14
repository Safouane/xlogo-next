// SPDX-License-Identifier: Apache-2.0
/**
 * What the two translation tools share (section 10.4): the Gemini client,
 * the language names given to the model, the glossary and the JSON files.
 * `translate.ts` translates the interface; `manual.ts` the manual.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LanguageCode } from '../../packages/locales/src/build';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const API = 'https://generativelanguage.googleapis.com/v1beta';

const here = dirname(fileURLToPath(import.meta.url));
export const root = join(here, '../..');
export const uiFolder = join(root, 'packages/locales/ui');

export const glossary = JSON.parse(readFileSync(join(here, 'glossary.json'), 'utf8')) as {
  keep: string[];
  /** How each language addresses the user, and similar house-style rules. */
  style: Partial<Record<string, string>>;
  terms: Record<string, string>;
};

export const LANGUAGE_NAMES: Readonly<Record<LanguageCode, string>> = {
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

export const model = process.env.GEMINI_MODEL ?? DEFAULT_MODEL;

export function readJson<T>(file: string, fallback: T): T {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback;
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One request to the model, answered as JSON. A busy or rate-limited API
 * (429, 500, 503) and an answer that is not JSON are tried again, up to five
 * times, waiting longer each time.
 */
export async function generate(system: string, prompt: string): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set.');
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
    const wait = Math.min(120_000, 5_000 * 2 ** (attempt - 1));
    if (!response.ok) {
      if ([429, 500, 503].includes(response.status) && attempt < 5) {
        const after = Number(response.headers.get('retry-after'));
        await pause(Number.isFinite(after) && after > 0 ? after * 1000 : wait);
        continue;
      }
      throw new Error(`Gemini API ${response.status}: ${(await response.text()).slice(0, 400)}`);
    }
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
    try {
      return JSON.parse(text);
    } catch (error) {
      if (attempt >= 5) throw new Error(`The model did not answer with JSON: ${text.slice(0, 200)}`, { cause: error });
      await pause(wait);
    }
  }
}

export async function checkModel(): Promise<void> {
  const response = await fetch(`${API}/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' } });
  if (!response.ok) throw new Error(`Model ${model} is not available (${response.status}). Set GEMINI_MODEL to a current model.`);
}

/** The command-line options both tools take. */
export function options(): { option(name: string): string | undefined; flag(name: string): boolean } {
  const args = process.argv.slice(2);
  return {
    option: (name) => {
      const index = args.indexOf(`--${name}`);
      return index >= 0 ? args[index + 1] : undefined;
    },
    flag: (name) => args.includes(`--${name}`),
  };
}

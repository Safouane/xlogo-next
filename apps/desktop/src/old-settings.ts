// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sanitizeSettings, type Settings, SETTINGS_LANGUAGES } from '@xlogo-next/host-api';

/**
 * Old XLogo's settings file (section 9.4): `.xlogo` in the home folder, XML
 * with a root `xlogo` whose elements mostly hold a `value` attribute, and
 * colours as signed 32-bit ARGB integers. What applies is imported; the rest
 * is skipped; the file is only read, never written.
 *
 * Elements whose meaning the specification does not give exactly (speed,
 * grid, axis, border, look and feel) are skipped rather than guessed.
 */
export const oldSettingsPath = (): string => path.join(os.homedir(), '.xlogo');

export const hasOldSettings = (): boolean => existsSync(oldSettingsPath());

interface XmlElement {
  readonly attributes: Record<string, string>;
  readonly text: string;
  readonly children: readonly XmlElement[];
  readonly name: string;
}

const decode = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');

/** A small, forgiving reader for the flat XML of the settings file. */
function parseElements(xml: string): XmlElement[] {
  const pattern = /<([A-Za-z_][\w.-]*)([^<>]*?)(\/>|>([\s\S]*?)<\/\1\s*>)/g;
  const elements: XmlElement[] = [];
  for (const match of xml.matchAll(pattern)) {
    const attributes: Record<string, string> = {};
    for (const attribute of match[2]!.matchAll(/([\w.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      attributes[attribute[1]!.toLowerCase()] = decode(attribute[3] ?? attribute[4] ?? '');
    }
    const inner = match[4] ?? '';
    const children = inner.includes('<') ? parseElements(inner) : [];
    elements.push({ name: match[1]!.toLowerCase(), attributes, text: children.length > 0 ? '' : decode(inner.trim()), children });
  }
  return elements;
}

/** A signed 32-bit ARGB integer as `#rrggbb`. */
export function argbToHex(value: string): string | undefined {
  const number = Number(value);
  if (!Number.isInteger(number) || number < -2147483648 || number > 4294967295) return undefined;
  const rgb = (number >>> 0) & 0xffffff;
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

const integer = (value: string | undefined): number | undefined => {
  if (value === undefined || !/^-?\d+$/.test(value.trim())) return undefined;
  return Number(value.trim());
};

const boolean = (value: string | undefined): boolean | undefined => {
  const text = value?.trim().toLowerCase();
  return text === 'true' ? true : text === 'false' ? false : undefined;
};

function languageOf(value: string | undefined): Settings['language'] | undefined {
  const text = value?.trim().toLowerCase().replace('_', '-');
  if (!text) return undefined;
  if (text === 'pt' || text === 'pt-br') return 'pt-BR';
  return SETTINGS_LANGUAGES.find((code) => code === text || text.startsWith(`${code}-`));
}

/** The settings that apply from an old settings text, by XLogo-Next name. */
export function readOldSettings(xml: string): Partial<Settings> {
  const root = parseElements(xml).find((element) => element.name === 'xlogo');
  const elements = root ? root.children : parseElements(xml);
  const byName = new Map(elements.map((element) => [element.name, element]));
  const value = (name: string): string | undefined => {
    const element = byName.get(name);
    return element ? (element.attributes.value ?? (element.text || undefined)) : undefined;
  };
  const found: Record<string, unknown> = {};
  const set = (key: keyof Settings, input: unknown): void => {
    if (input !== undefined) found[key] = input;
  };
  set('language', languageOf(value('lang')));
  set('tcpPort', integer(value('tcp_port')));
  set('turtleShape', integer(value('turtle_shape')));
  set('maxTurtles', integer(value('max_number_turtle')));
  set('penShape', integer(value('pen_shape')));
  set('clearScreenOnEditorClose', boolean(value('cleanscreen_leaving_editor')));
  set('clearVariablesOnEditorClose', boolean(value('clear_variables_closing_editor')));
  set('maxPenWidth', integer(value('pen_width_max')));
  set('penColor', value('pen_color') === undefined ? undefined : argbToHex(value('pen_color')!));
  set('screenColor', value('screen_color') === undefined ? undefined : argbToHex(value('screen_color')!));
  set('drawingWidth', integer(value('width')));
  set('drawingHeight', integer(value('height')));
  set('drawingQuality', integer(value('quality')));
  set('syntaxHighlighting', boolean(value('syntax_highlighting')));
  const font = byName.get('font');
  if (font) {
    set('codeFont', font.attributes.name || undefined);
    set('codeFontSize', integer(font.attributes.size));
  }
  const startup = byName.get('startup_files');
  if (startup) {
    const files = [
      ...(startup.attributes.value ? startup.attributes.value.split(/[;\n]/) : []),
      ...startup.children.map((child) => child.attributes.value ?? child.text),
      ...(startup.text ? startup.text.split(/[;\n]/) : []),
    ]
      .map((file) => file.trim())
      .filter((file) => /\.lgo$/i.test(file));
    if (files.length > 0) set('startupFiles', files);
  }
  // Only valid values survive, as for any settings file.
  return sanitizeSettings(found);
}

export function importOldSettings(): Partial<Settings> | undefined {
  if (!hasOldSettings()) return undefined;
  try {
    return readOldSettings(readFileSync(oldSettingsPath(), 'utf8'));
  } catch {
    return undefined;
  }
}

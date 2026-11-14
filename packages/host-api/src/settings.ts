// SPDX-License-Identifier: Apache-2.0

/**
 * The user's settings (section 8.2), kept by the main process in
 * `settings.json` in the per-user `XLogo-Next` folder. Settings arrive here
 * as they are added to Preferences.
 */

/** The 10 languages of section 10.1, as `@xlogo-next/locales` lists them. A test keeps the two lists equal. */
export const SETTINGS_LANGUAGES = ['ar', 'ca', 'de', 'el', 'en', 'es', 'fr', 'hu', 'it', 'pt-BR'] as const;
export type SettingsLanguage = (typeof SETTINGS_LANGUAGES)[number];

export const THEMES = ['light', 'dark', 'highContrast', 'system'] as const;
export type Theme = (typeof THEMES)[number];

export const BORDER_KINDS = ['color', 'pattern', 'image'] as const;
export type BorderKind = (typeof BORDER_KINDS)[number];

/** The four kinds of highlighted text of section 7.2. */
export const HIGHLIGHT_KINDS = ['command', 'comment', 'bracket', 'operand'] as const;
export type HighlightKind = (typeof HIGHLIGHT_KINDS)[number];

/** A highlight colour, or '' for the theme's own, and its styles. */
export interface HighlightStyleSetting {
  readonly color: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
}

/** Number of border patterns (section 11). */
export const BORDER_PATTERNS = 8;

export interface Settings {
  /** Interface and command language. XLogo-Next starts in French until the user chooses (decided 2026-11-11). */
  readonly language: SettingsLanguage;
  readonly theme: Theme;
  /** The drawing's share of the window, 0 to 1, as `setseparation` (section 6.3). */
  readonly separation: number;
  /** Colours in the procedure editor (7.2, 8.2 Highlighter). */
  readonly syntaxHighlighting: boolean;
  /** What closing the editor does (7.2, 8.2 Options). */
  readonly clearScreenOnEditorClose: boolean;
  readonly clearVariablesOnEditorClose: boolean;
  /** `.lgo` files loaded at start, whose procedures act as built-in commands (8.1). */
  readonly startupFiles: readonly string[];

  // General
  /** 0, slowest, to 10, full speed: the delay between turtle steps (4.8). */
  readonly drawingSpeed: number;

  // Turtle
  /** Shape 0 to 6 of the turtle at start and after `resetall`. */
  readonly turtleShape: number;

  // Options: the defaults of section 4.3, as `#rrggbb` colours.
  readonly screenColor: string;
  readonly penColor: string;
  readonly gridShown: boolean;
  readonly gridSize: number;
  readonly gridColor: string;
  readonly axesShown: boolean;
  readonly axisStep: number;
  readonly axisColor: string;
  /** What surrounds the drawing: a colour ('' for the theme's), one of the patterns, or an image file. */
  readonly borderKind: BorderKind;
  readonly borderColor: string;
  readonly borderPattern: number;
  readonly borderImage: string;
  /** -1 for no limit. */
  readonly maxPenWidth: number;
  /** 0 square, 1 round. */
  readonly penShape: number;
  /** 0 normal, 1 high, 2 low. High, smoothed, by default (decided 2026-11-14). */
  readonly drawingQuality: number;
  readonly maxTurtles: number;
  /** 1600 by 1000 by default, to fill a laptop's drawing area (decided 2026-11-14). */
  readonly drawingWidth: number;
  readonly drawingHeight: number;
  /** For the network commands (6.19); `-tcp_port` overrides it for one launch. */
  readonly tcpPort: number;

  // Sound (8.2)
  /** The General MIDI instrument a session starts with, 0 to 127. */
  readonly soundInstrument: number;
  /** 0 to 100. */
  readonly soundVolume: number;
  /** The name of a MIDI output device, or '' for the built-in synthesiser. */
  readonly midiOutput: string;

  // Font: the font of the history, command line and editor ('' for the default).
  readonly codeFont: string;
  readonly codeFontSize: number;

  // Highlighter
  readonly highlight: Readonly<Record<HighlightKind, HighlightStyleSetting>>;

  /**
   * The user's own corrections to the interface text, by language and string
   * key, made in Help > Translate (decision M5). They apply at once, on top of
   * the shipped text, and are exported to be merged into the project.
   */
  readonly translationCorrections: TranslationCorrections;

  /** Which set of defaults the file was saved with; see `upgradeDefaults`. */
  readonly defaultsVersion: number;
}

/**
 * 2: smoothed drawing and a 1600 by 1000 drawing by default, in place of
 * section 4.3's normal quality and 1000 by 1000 (decided 2026-11-14).
 */
export const DEFAULTS_VERSION = 2;

/**
 * Brings saved settings to the current defaults, once: a setting still at an
 * older default takes the new one, and a setting the user changed stays.
 * Normal quality was the default before version 2, so it moves to high.
 */
export function upgradeDefaults(saved: Partial<Settings>): Partial<Settings> {
  if ((saved.defaultsVersion ?? 1) >= DEFAULTS_VERSION) return saved;
  const upgraded: { -readonly [K in keyof Settings]?: Settings[K] } = { ...saved, defaultsVersion: DEFAULTS_VERSION };
  if (saved.drawingQuality === 0) upgraded.drawingQuality = 1;
  if (saved.drawingWidth === 1000 && saved.drawingHeight === 1000) upgraded.drawingWidth = 1600;
  return upgraded;
}

export type TranslationCorrections = Readonly<Partial<Record<SettingsLanguage, Readonly<Record<string, string>>>>>;

/** Limits on corrections, so a damaged settings file cannot grow without bound. */
const MAX_CORRECTIONS = 1000;
const MAX_CORRECTION_LENGTH = 2000;

/** Keeps the well-formed corrections: known languages, key-like names, text of a sensible length. */
function sanitizeCorrections(value: unknown): TranslationCorrections | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const result: Partial<Record<SettingsLanguage, Record<string, string>>> = {};
  for (const [language, entries] of Object.entries(value as Record<string, unknown>)) {
    if (!isOneOf(SETTINGS_LANGUAGES, language) || typeof entries !== 'object' || entries === null || Array.isArray(entries)) continue;
    const kept: Record<string, string> = {};
    for (const [key, text] of Object.entries(entries as Record<string, unknown>).slice(0, MAX_CORRECTIONS)) {
      if (/^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*$/.test(key) && key.length <= 100 && typeof text === 'string' && text.length <= MAX_CORRECTION_LENGTH) kept[key] = text;
    }
    if (Object.keys(kept).length > 0) result[language] = kept;
  }
  return result;
}

const PLAIN: HighlightStyleSetting = { color: '', bold: false, italic: false, underline: false };

export const DEFAULT_SETTINGS: Settings = {
  language: 'fr',
  theme: 'system',
  separation: 0.62,
  syntaxHighlighting: true,
  clearScreenOnEditorClose: false,
  clearVariablesOnEditorClose: false,
  startupFiles: [],
  drawingSpeed: 10,
  turtleShape: 0,
  screenColor: '#ffffff',
  penColor: '#000000',
  gridShown: false,
  gridSize: 20,
  gridColor: '#c0c0c0',
  axesShown: false,
  axisStep: 50,
  axisColor: '#808080',
  borderKind: 'color',
  borderColor: '',
  borderPattern: 0,
  borderImage: '',
  maxPenWidth: 100,
  penShape: 0,
  drawingQuality: 1,
  maxTurtles: 16,
  drawingWidth: 1600,
  drawingHeight: 1000,
  tcpPort: 1948,
  soundInstrument: 0,
  soundVolume: 80,
  midiOutput: '',
  codeFont: '',
  codeFontSize: 13,
  highlight: { command: { ...PLAIN, bold: true }, comment: { ...PLAIN, italic: true }, bracket: PLAIN, operand: PLAIN },
  translationCorrections: {},
  defaultsVersion: DEFAULTS_VERSION,
};

const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isIntegerIn = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

function sanitizeHighlight(value: unknown): Settings['highlight'] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const source = value as Record<string, unknown>;
  const result = { ...DEFAULT_SETTINGS.highlight } as Record<HighlightKind, HighlightStyleSetting>;
  for (const kind of HIGHLIGHT_KINDS) {
    const entry = source[kind] as Partial<Record<keyof HighlightStyleSetting, unknown>> | undefined;
    if (!entry || typeof entry !== 'object') continue;
    result[kind] = {
      color: entry.color === '' || isColor(entry.color) ? (entry.color as string) : result[kind].color,
      bold: typeof entry.bold === 'boolean' ? entry.bold : result[kind].bold,
      italic: typeof entry.italic === 'boolean' ? entry.italic : result[kind].italic,
      underline: typeof entry.underline === 'boolean' ? entry.underline : result[kind].underline,
    };
  }
  return result;
}

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T => typeof value === 'string' && (values as readonly string[]).includes(value);

/** Keeps the valid fields of an untrusted object, such as a settings file or a request from the interface. */
export function sanitizeSettings(input: unknown): Partial<Settings> {
  if (typeof input !== 'object' || input === null) return {};
  const source = input as Record<string, unknown>;
  const result: { -readonly [K in keyof Settings]?: Settings[K] } = {};
  if (isOneOf(SETTINGS_LANGUAGES, source.language)) result.language = source.language;
  if (isOneOf(THEMES, source.theme)) result.theme = source.theme;
  if (typeof source.separation === 'number' && source.separation >= 0 && source.separation <= 1) result.separation = source.separation;
  for (const key of ['syntaxHighlighting', 'clearScreenOnEditorClose', 'clearVariablesOnEditorClose'] as const) {
    if (typeof source[key] === 'boolean') result[key] = source[key];
  }
  if (Array.isArray(source.startupFiles) && source.startupFiles.every((file) => typeof file === 'string')) {
    result.startupFiles = (source.startupFiles as string[]).slice(0, 50);
  }
  const integers: [keyof Settings, number, number][] = [
    ['drawingSpeed', 0, 10],
    ['turtleShape', 0, 6],
    ['gridSize', 2, 1000],
    ['axisStep', 2, 1000],
    ['borderPattern', 0, BORDER_PATTERNS - 1],
    ['penShape', 0, 1],
    ['drawingQuality', 0, 2],
    ['maxTurtles', 1, 10_000],
    ['drawingWidth', 10, 4000],
    ['drawingHeight', 10, 4000],
    ['tcpPort', 1, 65_535],
    ['soundInstrument', 0, 127],
    ['soundVolume', 0, 100],
    ['codeFontSize', 8, 40],
  ];
  for (const [key, low, high] of integers) if (isIntegerIn(source[key], low, high)) (result as Record<string, unknown>)[key] = source[key];
  if (source.maxPenWidth === -1 || isIntegerIn(source.maxPenWidth, 1, 1000)) result.maxPenWidth = source.maxPenWidth as number;
  for (const key of ['screenColor', 'penColor', 'gridColor', 'axisColor'] as const) if (isColor(source[key])) result[key] = source[key];
  if (source.borderColor === '' || isColor(source.borderColor)) result.borderColor = source.borderColor as string;
  for (const key of ['gridShown', 'axesShown'] as const) if (typeof source[key] === 'boolean') result[key] = source[key];
  if (isOneOf(BORDER_KINDS, source.borderKind)) result.borderKind = source.borderKind;
  if (typeof source.borderImage === 'string' && source.borderImage.length < 1000) result.borderImage = source.borderImage;
  if (typeof source.codeFont === 'string' && source.codeFont.length < 200) result.codeFont = source.codeFont;
  if (typeof source.midiOutput === 'string' && source.midiOutput.length < 200) result.midiOutput = source.midiOutput;
  const highlight = sanitizeHighlight(source.highlight);
  if (highlight) result.highlight = highlight;
  const corrections = sanitizeCorrections(source.translationCorrections);
  if (corrections) result.translationCorrections = corrections;
  if (isIntegerIn(source.defaultsVersion, 1, 1000)) result.defaultsVersion = source.defaultsVersion;
  return result;
}

/** What the interface needs at start: the saved settings, and the language of this launch (`-lang`, section 9.2). */
export interface StartupState {
  readonly settings: Settings;
  readonly language: SettingsLanguage;
  readonly version: string;
  /** Program files and URLs from the command line (9.2), and whether `-a` asks to run the main command. */
  readonly files: readonly string[];
  readonly runMain: boolean;
  /** `--layout-check`: the main process steps through the views to measure them (7.1). */
  readonly layoutCheck: boolean;
  /** No settings were saved yet: the first-run language dialog shows (7.1, decision I4). */
  readonly firstRun: boolean;
  /** Old XLogo's settings file exists, so the first run may offer to import it (9.4). */
  readonly oldSettings: boolean;
}

/** What importing old XLogo's settings changed, by setting name. */
export interface ImportReport {
  readonly found: boolean;
  readonly imported: readonly string[];
}

/** A program file read by the main process: a path, or a URL fetched as text (12.3). */
export type ProgramFile = { readonly ok: true; readonly location: string; readonly text: string } | { readonly ok: false; readonly location: string; readonly detail: string };

/** A file type offered by a save dialog, with its name in the interface's language. */
export interface FileFilter {
  readonly name: string;
  readonly extensions: readonly string[];
}

/** A native menu entry, described by the interface in its language (section 8.1). */
export interface MenuEntry {
  /** Reported back by `onMenu` when clicked. Entries the main process handles itself use ids from `MAIN_MENU_IDS`. */
  readonly id?: string;
  readonly label?: string;
  /** Clipboard entries use the system's own commands. */
  readonly role?: 'cut' | 'copy' | 'paste' | 'selectAll';
  readonly accelerator?: string;
  readonly enabled?: boolean;
  readonly separator?: boolean;
  readonly submenu?: readonly MenuEntry[];
}

/** Menu entries and the texts of the dialogs the main process shows itself. */
export interface MenuDescription {
  readonly entries: readonly MenuEntry[];
  readonly texts: {
    readonly ok: string;
    readonly close: string;
    readonly aboutTitle: string;
    readonly aboutVersion: string;
    readonly aboutAttribution: string;
    readonly licenceTitle: string;
    readonly licenceHeading: string;
    readonly licenceBody: string;
    readonly diagnosticsTitle: string;
    readonly diagnosticsHeading: string;
    readonly diagnosticsSavedTo: string;
    readonly diagnosticsCopy: string;
    readonly diagnosticsOpenFolder: string;
    readonly quitTitle: string;
    readonly quitMessage: string;
    readonly quitButton: string;
    readonly cancel: string;
  };
}

export const MAIN_MENU_IDS = ['quit', 'licence', 'diagnostics', 'about'] as const;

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
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'fr',
  theme: 'system',
  separation: 0.62,
  syntaxHighlighting: true,
  clearScreenOnEditorClose: false,
  clearVariablesOnEditorClose: false,
  startupFiles: [],
};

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

export const MAIN_MENU_IDS = ['quit', 'scene3d', 'licence', 'diagnostics', 'about'] as const;

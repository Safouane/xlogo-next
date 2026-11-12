// SPDX-License-Identifier: Apache-2.0
import { SETTINGS_LANGUAGES, type SettingsLanguage } from '@xlogo-next/host-api';

/**
 * The command line of section 9.2:
 *
 *   xlogo-next [-a] [-lang xx] [-memory n] [-tcp_port n] [--benchmark] [file ...]
 */
export interface CommandLine {
  readonly benchmark: boolean;
  readonly benchmarkQuick: boolean;
  readonly benchmarkOut: string | undefined;
  readonly diagnosticsOut: string | undefined;
  /** `--layout-check=<folder>`: measure each view of the interface, save screenshots there, and quit. */
  readonly layoutOut: string | undefined;
  /** `-lang xx`: the language of this launch only. */
  readonly language: SettingsLanguage | undefined;
  /** `-a`: run the main command after loading the files. */
  readonly runMain: boolean;
  /** `-tcp_port n`, for the network commands. */
  readonly tcpPort: number | undefined;
  /** `.lgo` files and URLs to load at start. */
  readonly files: readonly string[];
}

/** `-lang pt` and `-lang pt-br` both mean Brazilian Portuguese, as old XLogo shortcuts may use either. */
function languageOption(value: string | undefined): SettingsLanguage | undefined {
  if (!value) return undefined;
  const wanted = value.toLowerCase();
  if (wanted === 'pt' || wanted === 'pt-br' || wanted === 'pt_br') return 'pt-BR';
  return SETTINGS_LANGUAGES.find((code) => code === wanted);
}

/** Options that take a value; `-memory` is accepted and ignored, so existing shortcuts keep working. */
const WITH_VALUE = new Set(['-lang', '-memory', '-tcp_port']);

export const isProgramLocation = (argument: string): boolean => /^https?:\/\//i.test(argument) || /\.lgo$/i.test(argument);

/**
 * Reads the command line. `skip` is how many leading arguments are the
 * program itself: 1 for the installed app, 2 when Electron runs the
 * repository (`electron .`).
 */
export function parseCommandLine(argv: readonly string[], skip = 1): CommandLine {
  const valueOf = (flag: string): string | undefined => {
    const prefix = `${flag}=`;
    return argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
  };
  const followingOf = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const files: string[] = [];
  const rest = argv.slice(skip);
  for (let index = 0; index < rest.length; index++) {
    const argument = rest[index]!;
    if (WITH_VALUE.has(argument)) index++;
    else if (!argument.startsWith('-') && isProgramLocation(argument)) files.push(argument);
  }
  const port = Number(followingOf('-tcp_port'));
  const quick = argv.includes('--benchmark-quick');
  return {
    benchmark: argv.includes('--benchmark') || quick,
    benchmarkQuick: quick,
    benchmarkOut: valueOf('--benchmark-out'),
    diagnosticsOut: valueOf('--diagnostics-out'),
    layoutOut: valueOf('--layout-check'),
    language: languageOption(followingOf('-lang')),
    runMain: rest.includes('-a'),
    tcpPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined,
    files,
  };
}

// SPDX-License-Identifier: Apache-2.0
import { SETTINGS_LANGUAGES, type SettingsLanguage } from '@xlogo-next/host-api';

export interface CommandLine {
  readonly benchmark: boolean;
  readonly benchmarkQuick: boolean;
  readonly benchmarkOut: string | undefined;
  readonly diagnosticsOut: string | undefined;
  /** `-lang xx`: the language of this launch only (section 9.2). */
  readonly language: SettingsLanguage | undefined;
}

/** `-lang pt` and `-lang pt-br` both mean Brazilian Portuguese, as old XLogo shortcuts may use either. */
function languageOption(value: string | undefined): SettingsLanguage | undefined {
  if (!value) return undefined;
  const wanted = value.toLowerCase();
  if (wanted === 'pt' || wanted === 'pt-br' || wanted === 'pt_br') return 'pt-BR';
  return SETTINGS_LANGUAGES.find((code) => code === wanted);
}

export function parseCommandLine(argv: readonly string[]): CommandLine {
  const valueOf = (flag: string): string | undefined => {
    const prefix = `${flag}=`;
    return argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
  };
  const followingOf = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const quick = argv.includes('--benchmark-quick');
  return {
    benchmark: argv.includes('--benchmark') || quick,
    benchmarkQuick: quick,
    benchmarkOut: valueOf('--benchmark-out'),
    diagnosticsOut: valueOf('--diagnostics-out'),
    language: languageOption(followingOf('-lang')),
  };
}

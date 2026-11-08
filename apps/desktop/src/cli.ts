// SPDX-License-Identifier: Apache-2.0

export interface CommandLine {
  readonly benchmark: boolean;
  readonly benchmarkQuick: boolean;
  readonly benchmarkOut: string | undefined;
  readonly diagnosticsOut: string | undefined;
}

export function parseCommandLine(argv: readonly string[]): CommandLine {
  const valueOf = (flag: string): string | undefined => {
    const prefix = `${flag}=`;
    return argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
  };
  const quick = argv.includes('--benchmark-quick');
  return {
    benchmark: argv.includes('--benchmark') || quick,
    benchmarkQuick: quick,
    benchmarkOut: valueOf('--benchmark-out'),
    diagnosticsOut: valueOf('--diagnostics-out'),
  };
}

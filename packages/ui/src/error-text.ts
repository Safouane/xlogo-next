// SPDX-License-Identifier: Apache-2.0
import type { Translator, UiKey } from '@xlogo-next/locales';
import type { RunResult } from './engine-protocol';

/**
 * The message of a Logo error in the active language (section 3.9). The
 * engine gives a stable key and a detail; tests compare keys, not wording.
 */
export function errorText(t: Translator, result: Pick<RunResult, 'errorKey' | 'detail' | 'procedure'>): string {
  const key = result.errorKey ?? 'error.internal';
  const detail = result.detail ?? '';
  const values: Record<string, string> = { detail, hasDetail: detail === '' ? 'no' : 'yes' };
  if (key === 'error.wrongType') {
    // The detail is "command: value".
    const split = detail.indexOf(': ');
    values.command = split > 0 ? detail.slice(0, split) : detail;
    values.value = split > 0 ? detail.slice(split + 2) : '';
  }
  const known = `error.${key.replace(/^error\./, '')}` as UiKey;
  let text: string;
  try {
    text = t(known, values);
  } catch {
    text = '';
  }
  if (!text || text === known) text = t('error.internal', { detail: detail ? `${key}: ${detail}` : key });
  return result.procedure ? `${text} ${t('error.inProcedure', { procedure: result.procedure })}` : text;
}

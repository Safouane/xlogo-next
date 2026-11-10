// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from './index';

/**
 * Project-written additions to the captured command tables. The captured
 * tables themselves are never edited (section 10.2).
 */

/** The four named comparisons, which section 6.8 adds to English. Old XLogo has them only in French and Spanish. */
export const englishAdditions: Readonly<Record<string, readonly string[]>> = {
  'greater?': ['greater?', 'greaterp'],
  'greaterorequal?': ['greaterorequal?', 'greaterorequalp'],
  'less?': ['less?', 'lessp'],
  'lessorequal?': ['lessorequal?', 'lessorequalp'],
};

/**
 * The word `trace` prints for "returns". English comes from section 6.11.
 * The other languages are item C1, still to be captured; until then they use
 * the English word.
 */
export function returnsWord(_language: LanguageCode): string {
  return 'returns';
}

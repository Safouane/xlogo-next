// SPDX-License-Identifier: Apache-2.0
import { checkTranslation, type LanguageCode } from '@xlogo-next/locales';

/**
 * The user's corrections that can be used (decision M5): each must still pass
 * the checks of section 10.4, so one made before its English string changed,
 * or one damaged in the settings file, is left out rather than shown broken.
 * Loaded only when there are corrections.
 */
export function usableCorrections(language: LanguageCode, corrections: Readonly<Record<string, string>>): Record<string, string> {
  if (language === 'en') return {};
  const refused = new Set(checkTranslation(language, corrections).map((problem) => problem.key));
  return Object.fromEntries(Object.entries(corrections).filter(([key]) => !refused.has(key)));
}

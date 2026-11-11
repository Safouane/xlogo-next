// SPDX-License-Identifier: Apache-2.0
import type { Translator, UiKey } from '@xlogo-next/locales';

/**
 * Puts the active language's text into the page: `data-text` sets the
 * text, `data-title` the tooltip, `data-label` the screen-reader label and
 * `data-placeholder` the hint of an input. Run again after a language change.
 */
export function applyTexts(root: ParentNode, t: Translator): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-text]')) element.textContent = t(element.dataset.text as UiKey);
  for (const element of root.querySelectorAll<HTMLElement>('[data-title]')) {
    const text = t(element.dataset.title as UiKey);
    element.title = text;
    if (!element.dataset.label && !element.textContent?.trim()) element.setAttribute('aria-label', text);
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-label]')) element.setAttribute('aria-label', t(element.dataset.label as UiKey));
  for (const element of root.querySelectorAll<HTMLInputElement>('[data-placeholder]')) element.placeholder = t(element.dataset.placeholder as UiKey);
}

/** Sets the page's language and direction. The drawing area keeps `dir="ltr"` (section 10.1). */
export function applyLanguage(t: Translator): void {
  document.documentElement.lang = t.language;
  document.documentElement.dir = t.direction;
}

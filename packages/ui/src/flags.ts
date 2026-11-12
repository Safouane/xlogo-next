// SPDX-License-Identifier: Apache-2.0
import type { LanguageCode } from '@xlogo-next/locales';

/**
 * The language flags of section 11, drawn for XLogo-Next as simple SVG in a
 * rounded rectangle and always shown with the language's own name. Arabic
 * has no flag, only its name (decision I5). English uses the Union flag,
 * drawn in its 2:1 proportions and centred.
 */
const stripes = (colors: readonly string[], vertical: boolean): string => {
  const size = (vertical ? 30 : 20) / colors.length;
  return colors
    .map((color, index) => (vertical ? `<rect x="${index * size}" width="${size}" height="20" fill="${color}"/>` : `<rect y="${index * size}" width="30" height="${size}" fill="${color}"/>`))
    .join('');
};

const FLAGS: Partial<Record<LanguageCode, string>> = {
  ca: stripes(['#fcdd09', '#da121a', '#fcdd09', '#da121a', '#fcdd09', '#da121a', '#fcdd09', '#da121a', '#fcdd09'], false),
  de: stripes(['#000000', '#dd0000', '#ffce00'], false),
  el:
    stripes(['#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf', '#ffffff', '#0d5eaf'], false) +
    '<rect width="11.11" height="11.11" fill="#0d5eaf"/><rect y="4.44" width="11.11" height="2.22" fill="#ffffff"/><rect x="4.44" width="2.22" height="11.11" fill="#ffffff"/>',
  en:
    '<rect width="30" height="20" fill="#012169"/>' +
    '<g transform="translate(-5 0) scale(0.6667)">' +
    '<path d="M0 0 60 30M60 0 0 30" stroke="#ffffff" stroke-width="6"/>' +
    '<path d="M0 0 60 30M60 0 0 30" stroke="#c8102e" stroke-width="2"/>' +
    '<path d="M30 0v30M0 15h60" stroke="#ffffff" stroke-width="10"/>' +
    '<path d="M30 0v30M0 15h60" stroke="#c8102e" stroke-width="6"/></g>',
  es: '<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>',
  fr: stripes(['#002654', '#ffffff', '#ce1126'], true),
  hu: stripes(['#ce2939', '#ffffff', '#477050'], false),
  it: stripes(['#008c45', '#f4f5f0', '#cd212a'], true),
  'pt-BR':
    '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.2 27.6 10 15 17.8 2.4 10z" fill="#ffdf00"/>' +
    '<circle cx="15" cy="10" r="4.4" fill="#002776"/><path d="M10.8 9.2c2.8-.6 6-.3 8.4 1.2" stroke="#ffffff" stroke-width="0.8" fill="none"/>',
};

let clipId = 0;

/** The flag of a language as SVG markup, or an empty string for Arabic. */
export function flagSvg(language: LanguageCode, width = 30): string {
  const flag = FLAGS[language];
  if (!flag) return '';
  const id = `flag-clip-${++clipId}`;
  return `<svg class="flag" viewBox="0 0 30 20" width="${width}" height="${(width * 2) / 3}" aria-hidden="true" focusable="false">
    <clipPath id="${id}"><rect width="30" height="20" rx="3"/></clipPath>
    <g clip-path="url(#${id})">${flag}</g><rect x="0.25" y="0.25" width="29.5" height="19.5" rx="2.8" fill="none" stroke="rgb(0 0 0 / 0.18)" stroke-width="0.5"/></svg>`;
}

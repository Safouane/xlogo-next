// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TEXT_SIZE, type HistoryLine, type HistoryStyle, lineText } from './history-text';

/**
 * File, Text, Save as (section 8.1): the history as RTF keeping colours and
 * styles, and as HTML or plain text. Errors are red and typed commands grey,
 * as on screen.
 */

const ERROR_RGB = [179, 38, 30] as const;
const COMMAND_RGB = [90, 102, 119] as const;
const BASE_POINTS = 10;

export function historyText(lines: readonly HistoryLine[]): string {
  return `${lines.map(lineText).join('\r\n')}\r\n`;
}

const lineColor = (line: HistoryLine): readonly number[] | undefined =>
  line.kind === 'error' ? ERROR_RGB : line.kind === 'command' ? COMMAND_RGB : undefined;

// RTF

function rtfEscape(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (char === '\\' || char === '{' || char === '}') out += `\\${char}`;
    else if (code < 128) out += char;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      // Characters beyond the basic plane go as a UTF-16 surrogate pair.
      const high = 0xd800 + ((code - 0x10000) >> 10);
      const low = 0xdc00 + ((code - 0x10000) & 0x3ff);
      out += `\\u${high - 65536}?\\u${low - 65536}?`;
    }
  }
  return out;
}

export function historyRtf(lines: readonly HistoryLine[]): string {
  const colors: string[] = [];
  const fonts = ['Consolas'];
  const colorIndex = (rgb: readonly number[]): number => {
    const entry = `\\red${rgb[0]}\\green${rgb[1]}\\blue${rgb[2]};`;
    let index = colors.indexOf(entry);
    if (index < 0) index = colors.push(entry) - 1;
    return index + 1;
  };
  const fontIndex = (name: string): number => {
    let index = fonts.indexOf(name);
    if (index < 0) index = fonts.push(name) - 1;
    return index;
  };
  const body: string[] = [];
  for (const line of lines) {
    let paragraph = '';
    for (const segment of line.segments) {
      const style: HistoryStyle = segment.style ?? {};
      const rgb = style.color ?? lineColor(line);
      const points = ((style.size ?? DEFAULT_TEXT_SIZE) / DEFAULT_TEXT_SIZE) * BASE_POINTS;
      const controls = [`\\f${style.font ? fontIndex(style.font) : 0}`, `\\fs${Math.round(points * 2)}`];
      if (rgb) controls.push(`\\cf${colorIndex(rgb)}`);
      for (const name of style.styles ?? []) {
        controls.push({ bold: '\\b', italic: '\\i', underline: '\\ul', strike: '\\strike', superscript: '\\super', subscript: '\\sub', none: '' }[name]);
      }
      paragraph += `{${controls.join('')} ${rtfEscape(segment.text)}}`;
    }
    body.push(`${paragraph}\\par`);
  }
  const fontTable = fonts.map((name, index) => `{\\f${index}\\fmodern ${rtfEscape(name)};}`).join('');
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl${fontTable}}{\\colortbl;${colors.join('')}}\r\n${body.join('\r\n')}\r\n}`;
}

// HTML

const htmlEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function htmlStyle(style: HistoryStyle | undefined, line: HistoryLine): string {
  const rules: string[] = [];
  const rgb = style?.color ?? lineColor(line);
  if (rgb) rules.push(`color:rgb(${rgb.join(',')})`);
  if (style?.size !== undefined) rules.push(`font-size:${(style.size / DEFAULT_TEXT_SIZE).toFixed(3)}em`);
  if (style?.font) rules.push(`font-family:'${style.font.replace(/['"<>&;\\{}]/g, '')}'`);
  const decorations: string[] = [];
  for (const name of style?.styles ?? []) {
    if (name === 'bold') rules.push('font-weight:bold');
    if (name === 'italic') rules.push('font-style:italic');
    if (name === 'underline') decorations.push('underline');
    if (name === 'strike') decorations.push('line-through');
    if (name === 'superscript') rules.push('vertical-align:super;font-size:smaller');
    if (name === 'subscript') rules.push('vertical-align:sub;font-size:smaller');
  }
  if (decorations.length > 0) rules.push(`text-decoration:${decorations.join(' ')}`);
  return rules.length > 0 ? ` style="${rules.join(';')}"` : '';
}

export function historyHtml(lines: readonly HistoryLine[], title: string, language: string, direction: 'ltr' | 'rtl'): string {
  const body = lines
    .map((line) => `<div>${line.segments.map((segment) => `<span${htmlStyle(segment.style, line)}>${htmlEscape(segment.text)}</span>`).join('') || '&nbsp;'}</div>`)
    .join('\n');
  return `<!doctype html>
<html lang="${htmlEscape(language)}" dir="${direction}">
<head><meta charset="utf-8"><title>${htmlEscape(title)}</title>
<style>body{font:13px/1.45 Consolas,"Cascadia Mono",monospace;white-space:pre-wrap;margin:16px}div{unicode-bidi:plaintext}</style></head>
<body>
${body}
</body>
</html>
`;
}

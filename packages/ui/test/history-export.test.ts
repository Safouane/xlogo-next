// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { historyHtml, historyRtf, historyText } from '../src/history-export';
import type { HistoryLine } from '../src/history-text';

const lines: HistoryLine[] = [
  { segments: [{ text: 'print "hello' }], kind: 'command' },
  { segments: [{ text: 'red ', style: { color: [200, 0, 0], styles: ['bold'] } }, { text: 'plain {x} \\ é 😀 مرحبا' }] },
  { segments: [{ text: ':size has no value.' }], kind: 'error' },
];

describe('saving the history (8.1)', () => {
  it('writes plain text with Windows line ends', () => {
    expect(historyText(lines)).toBe('print "hello\r\nred plain {x} \\ é 😀 مرحبا\r\n:size has no value.\r\n');
  });

  it('writes RTF with colours, styles and escaped characters', () => {
    const rtf = historyRtf(lines);
    expect(rtf.startsWith('{\\rtf1\\ansi')).toBe(true);
    expect(rtf).toContain('\\red200\\green0\\blue0;');
    expect(rtf).toMatch(/\\cf\d\\b red /);
    expect(rtf).toContain('plain \\{x\\} \\\\ \\u233? \\u-10179?\\u-8704? \\u1605?');
    expect(rtf.endsWith('}')).toBe(true);
  });

  it('writes HTML with escaped text and the language direction', () => {
    const html = historyHtml(lines, 'History', 'ar', 'rtl');
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('<span style="color:rgb(200,0,0);font-weight:bold">red </span>');
    expect(html).toContain('print &quot;hello');
    expect(html).toContain('color:rgb(179,38,30)');
  });
});

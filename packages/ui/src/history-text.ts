// SPDX-License-Identifier: Apache-2.0
import type { Rgb, TextStyle } from '@xlogo-next/core';

/**
 * Printed text with the appearance `settextsize`, `settextcolor`,
 * `settextname` and `setstyle` gave it (section 6.6). Default text has no
 * style object, so it follows the theme.
 */
export interface HistoryStyle {
  /** `textsize`; 12 is the default size. */
  readonly size?: number;
  readonly color?: Rgb;
  readonly font?: string;
  readonly styles?: readonly TextStyle[];
}

export interface Segment {
  readonly text: string;
  readonly style?: HistoryStyle;
}

/** One line of the history: printed segments, a command typed, or an error. */
export interface HistoryLine {
  readonly segments: readonly Segment[];
  readonly kind?: 'command' | 'error';
}

export const DEFAULT_TEXT_SIZE = 12;

export const lineText = (line: HistoryLine): string => line.segments.map((segment) => segment.text).join('');

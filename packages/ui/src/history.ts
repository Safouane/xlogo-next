// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_TEXT_SIZE, type HistoryLine, type HistoryStyle, lineText } from './history-text';

/** Lines kept; the oldest go first. Enough for long lessons, within the memory budget. */
const MAX_LINES = 10_000;
/** Lines per block. Blocks out of view skip layout and painting (`content-visibility`). */
const CHUNK_LINES = 200;

function applyStyle(span: HTMLElement, style: HistoryStyle): void {
  if (style.size !== undefined) span.style.fontSize = `${style.size / DEFAULT_TEXT_SIZE}em`;
  if (style.color) span.style.color = `rgb(${style.color[0]} ${style.color[1]} ${style.color[2]})`;
  if (style.font) span.style.fontFamily = `"${style.font.replace(/"/g, '')}"`;
  for (const name of style.styles ?? []) {
    if (name === 'bold') span.style.fontWeight = '700';
    else if (name === 'italic') span.style.fontStyle = 'italic';
    else if (name === 'underline' || name === 'strike') {
      span.style.textDecorationLine = `${span.style.textDecorationLine} ${name === 'strike' ? 'line-through' : 'underline'}`.trim();
    } else if (name === 'superscript' || name === 'subscript') {
      span.style.verticalAlign = name === 'superscript' ? 'super' : 'sub';
      span.style.fontSize = `calc(${span.style.fontSize || '1em'} * 0.75)`;
    }
  }
}

/**
 * The history (section 7.1): each command with its output, errors in red,
 * and printed text in the styles of 6.6. Clicking a line puts it back on the
 * command line. It stays fast in long sessions: lines go in blocks that the
 * browser skips while out of view, appends are batched per frame, and the
 * oldest lines go after `MAX_LINES`.
 */
export class HistoryView {
  private readonly lines: HistoryLine[] = [];
  private readonly blocks: HTMLElement[] = [];
  private queued: HistoryLine[] = [];
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Called with a line's text when the user clicks it. */
  onPick: (text: string) => void = () => {};

  constructor(private readonly container: HTMLElement) {
    container.addEventListener('click', (event) => {
      const line = (event.target as HTMLElement).closest<HTMLElement>('.line');
      // A click that ends a text selection is for copying, not picking.
      if (!line || !window.getSelection()?.isCollapsed) return;
      this.onPick(line.textContent ?? '');
    });
  }

  append(lines: readonly HistoryLine[]): void {
    this.queued.push(...lines);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => this.flush());
    // A hidden or minimised window gets no frames; the lines still arrive.
    this.timer = setTimeout(() => this.flush(), 250);
  }

  appendText(text: string, kind?: HistoryLine['kind']): void {
    this.append([{ segments: [{ text }], ...(kind ? { kind } : {}) }]);
  }

  clear(): void {
    this.queued = [];
    this.lines.length = 0;
    this.blocks.length = 0;
    this.container.replaceChildren();
  }

  /** The whole history as plain text. */
  text(): string {
    return this.allLines().map(lineText).join('\n');
  }

  /** Every line with its styles, for saving (section 8.1). */
  allLines(): readonly HistoryLine[] {
    return [...this.lines, ...this.queued];
  }

  /** Shows queued lines now, as before a test reads the page. */
  flush(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = 0;
    if (this.queued.length === 0) return;
    const atBottom = this.container.scrollHeight - this.container.scrollTop - this.container.clientHeight < 24;
    for (const line of this.queued) this.render(line);
    this.queued = [];
    while (this.lines.length > MAX_LINES && this.blocks.length > 1) {
      const oldest = this.blocks.shift()!;
      this.lines.splice(0, oldest.childElementCount);
      oldest.remove();
    }
    if (atBottom) this.container.scrollTop = this.container.scrollHeight;
  }

  private render(line: HistoryLine): void {
    let block = this.blocks[this.blocks.length - 1];
    if (!block || block.childElementCount >= CHUNK_LINES) {
      block = document.createElement('div');
      block.className = 'history-block';
      this.container.append(block);
      this.blocks.push(block);
    }
    const element = document.createElement('div');
    element.className = line.kind ? `line ${line.kind}` : 'line';
    for (const segment of line.segments) {
      if (!segment.style) {
        element.append(segment.text);
        continue;
      }
      const span = document.createElement('span');
      span.textContent = segment.text;
      applyStyle(span, segment.style);
      element.append(span);
    }
    // An empty line keeps its height.
    if (line.segments.length === 0) element.append('​');
    block.append(element);
    this.lines.push(line);
  }
}

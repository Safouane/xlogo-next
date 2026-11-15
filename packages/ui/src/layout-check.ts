// SPDX-License-Identifier: Apache-2.0

/**
 * The layout check of the interface phase: section 7.1 asks for an interface
 * usable at 1366 by 768 and correct at 125 % and 150 % Windows scaling. Run
 * with `--layout-check=<folder>`, the main process steps through the views
 * below; for each, this module opens it and reports every control that
 * falls outside the window, and every bar or button whose content is cut
 * off. The main process adds a screenshot of each view.
 */

export interface LayoutProblem {
  readonly element: string;
  readonly problem: string;
}

export interface LayoutStep {
  readonly name: string;
  readonly viewport: readonly [number, number];
  readonly devicePixelRatio: number;
  readonly problems: readonly LayoutProblem[];
}

/** The views the check opens, in order. */
export const LAYOUT_STEPS = [
  'main',
  'controls',
  'network',
  'preferences:general',
  'preferences:turtle',
  'preferences:options',
  'preferences:sound',
  'preferences:font',
  'preferences:highlighter',
  'editor',
  'manual',
  'manual:reference',
  'translate',
  'languages',
] as const;

export interface LayoutViews {
  openPreferences(tab: string): Promise<void>;
  openEditor(): Promise<void>;
  openManual(page?: string): Promise<void>;
  openTranslate(): Promise<void>;
  openLanguages(): Promise<void>;
  /** A button and a drop-down list on the drawing (6.17). */
  showControls(): void;
  /** The network indicator in the toolbar, as while listentcp waits (7.1). */
  showNetwork(): void;
  closeAll(): void;
}

function describe(element: Element): string {
  const id = element.id ? `#${element.id}` : '';
  const classes = typeof element.className === 'string' && element.className ? `.${element.className.trim().split(/\s+/).join('.')}` : '';
  const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  return `${element.tagName.toLowerCase()}${id}${classes}${text ? ` "${text}"` : ''}`;
}

const isShown = (element: Element): boolean => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';

/** Controls that must be fully inside the window, and bars whose content must not be cut off. */
const MUST_FIT = [
  '.toolbar .tool',
  '#command',
  '#history',
  '#stage',
  'dialog[open]',
  'dialog[open] button',
  'dialog[open] [role="tab"]',
  'dialog[open] select',
  'dialog[open] input:not([type="radio"]):not(.color-picker)',
  '.panel-cover:not([hidden]) .panel-header > *',
  '.panel-cover:not([hidden]) .editor-footer input',
].join(', ');
const MUST_NOT_OVERFLOW = ['.toolbar', '.panel-cover:not([hidden]) .panel-header', 'dialog[open] .dialog-actions', 'dialog[open] .panel-header', '.toolbar .tool', 'dialog[open] button'].join(', ');

/** The nearest ancestor that scrolls, if any: what is inside it can be reached by scrolling. */
function scrollingAncestor(element: Element): Element | undefined {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY, overflowX } = getComputedStyle(parent);
    if (parent.tagName === 'DIALOG' || parent.classList.contains('panel-cover')) return undefined;
    const scrolls = /auto|scroll/.test(overflowY) || /auto|scroll/.test(overflowX);
    if (scrolls && (parent.scrollHeight > parent.clientHeight + 1 || parent.scrollWidth > parent.clientWidth + 1)) return parent;
  }
  return undefined;
}

export function measureLayout(name: string): LayoutStep {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const problems: LayoutProblem[] = [];
  for (const element of document.querySelectorAll(MUST_FIT)) {
    if (!isShown(element)) continue;
    // Inside a scrolling area, the area itself must fit; its content may scroll.
    const box = (scrollingAncestor(element) ?? element).getBoundingClientRect();
    if (box.left < -1 || box.top < -1 || box.right > width + 1 || box.bottom > height + 1) {
      problems.push({ element: describe(element), problem: `outside the window: ${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}` });
    }
  }
  // A dialog or panel that scrolls as a whole can hide its own title or buttons.
  for (const element of document.querySelectorAll<HTMLElement>('dialog[open], .panel-cover:not([hidden])')) {
    if (element.scrollHeight > element.clientHeight + 1) problems.push({ element: describe(element), problem: `scrolls as a whole: ${element.scrollHeight} tall in ${element.clientHeight}` });
  }
  for (const element of document.querySelectorAll<HTMLElement>(MUST_NOT_OVERFLOW)) {
    if (!isShown(element)) continue;
    if (element.scrollWidth > element.clientWidth + 1) problems.push({ element: describe(element), problem: `content cut off: ${element.scrollWidth} wide in ${element.clientWidth}` });
  }
  return { name, viewport: [width, height], devicePixelRatio: window.devicePixelRatio, problems };
}

/** Opens one view and measures it. The main process takes its screenshot afterwards. */
export async function layoutStep(name: string, views: LayoutViews): Promise<LayoutStep> {
  views.closeAll();
  if (name.startsWith('preferences:')) await views.openPreferences(name.slice('preferences:'.length));
  else if (name === 'editor') await views.openEditor();
  else if (name === 'manual') await views.openManual();
  else if (name === 'manual:reference') await views.openManual('reference');
  else if (name === 'translate') await views.openTranslate();
  else if (name === 'languages') await views.openLanguages();
  else if (name === 'controls') views.showControls();
  else if (name === 'network') views.showNetwork();
  await new Promise((resolve) => setTimeout(resolve, 300));
  return measureLayout(name);
}

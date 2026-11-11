// SPDX-License-Identifier: Apache-2.0

/**
 * The bar between the drawing and the history (section 7.1). Its position is
 * the drawing's share of the window, 0 to 1, the value `setseparation` sets
 * (6.3). It can be dragged, or moved with the arrow, Home and End keys. In a
 * right-to-left language the drawing is on the right, so the drag direction
 * follows the layout.
 */
export class Splitter {
  private share: number;
  /** Called when the user has finished moving the bar. */
  onCommit: (share: number) => void = () => {};

  constructor(
    private readonly panes: HTMLElement,
    private readonly drawing: HTMLElement,
    private readonly bar: HTMLElement,
    share: number,
  ) {
    this.share = share;
    this.apply();
    bar.addEventListener('pointerdown', (event) => this.drag(event));
    bar.addEventListener('keydown', (event) => this.key(event));
    new ResizeObserver(() => this.apply()).observe(panes);
  }

  get value(): number {
    return this.share;
  }

  /** Sets the share without telling `onCommit`, as when settings or `setseparation` change it. */
  set(share: number): void {
    this.share = Math.min(1, Math.max(0, share));
    this.apply();
  }

  private apply(): void {
    const room = Math.max(0, this.panes.clientWidth - this.bar.offsetWidth);
    this.drawing.style.width = `${Math.round(room * this.share)}px`;
    this.bar.setAttribute('aria-valuenow', String(Math.round(this.share * 100)));
  }

  private shareAt(clientX: number): number {
    const box = this.panes.getBoundingClientRect();
    const room = Math.max(1, box.width - this.bar.offsetWidth);
    const rightToLeft = getComputedStyle(this.panes).direction === 'rtl';
    const offset = rightToLeft ? box.right - clientX : clientX - box.left;
    return Math.min(1, Math.max(0, (offset - this.bar.offsetWidth / 2) / room));
  }

  private drag(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    this.bar.setPointerCapture(event.pointerId);
    this.bar.classList.add('dragging');
    const move = (moved: PointerEvent): void => this.set(this.shareAt(moved.clientX));
    const end = (): void => {
      this.bar.removeEventListener('pointermove', move);
      this.bar.classList.remove('dragging');
      this.onCommit(this.share);
    };
    this.bar.addEventListener('pointermove', move);
    this.bar.addEventListener('lostpointercapture', end, { once: true });
  }

  private key(event: KeyboardEvent): void {
    const rightToLeft = getComputedStyle(this.panes).direction === 'rtl';
    const step = event.shiftKey ? 0.1 : 0.02;
    const towardsHistory = rightToLeft ? 'ArrowLeft' : 'ArrowRight';
    const towardsDrawing = rightToLeft ? 'ArrowRight' : 'ArrowLeft';
    let share: number | undefined;
    if (event.key === towardsHistory) share = this.share + step;
    else if (event.key === towardsDrawing) share = this.share - step;
    else if (event.key === 'Home') share = 0;
    else if (event.key === 'End') share = 1;
    if (share === undefined) return;
    event.preventDefault();
    this.set(share);
    this.onCommit(this.share);
  }
}

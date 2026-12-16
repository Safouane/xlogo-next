// SPDX-License-Identifier: Apache-2.0

/** A region of the drawing, in the canvas's own pixels. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Smaller drags are clicks, which choose the whole drawing again. */
const MIN_DRAG = 5;

/**
 * Capture image (section 8.1): "dragging on the drawing selects a region
 * first". While no program runs, a drag on the drawing marks a rectangle;
 * a click clears it. Save, Print and Copy then use that region, or the whole
 * drawing.
 */
export class CaptureSelection {
  private readonly box: HTMLElement;
  private region: Region | undefined;

  constructor(
    private readonly stage: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly programRunning: () => boolean,
  ) {
    this.box = document.createElement('div');
    this.box.className = 'capture-selection';
    this.box.hidden = true;
    stage.append(this.box);
    stage.addEventListener('pointerdown', (event) => this.start(event));
  }

  /** The chosen region, or undefined for the whole drawing. */
  get selected(): Region | undefined {
    return this.region;
  }

  clear(): void {
    this.region = undefined;
    this.box.hidden = true;
  }

  private start(event: PointerEvent): void {
    if (event.button !== 0 || event.ctrlKey || this.programRunning()) return;
    // A press on an on-screen control (6.17) is the control's, not the start of a selection.
    if ((event.target as Element | null)?.closest('.logo-control')) return;
    const origin = { x: event.clientX, y: event.clientY };
    this.stage.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent): void => this.show(origin, moved);
    const cleanup = (): void => {
      this.stage.removeEventListener('pointermove', move);
      this.stage.removeEventListener('pointerup', end);
      this.stage.removeEventListener('pointercancel', cancel);
    };
    const cancel = (): void => {
      cleanup();
      this.clear();
    };
    const end = (ended: PointerEvent): void => {
      cleanup();
      if (Math.abs(ended.clientX - origin.x) < MIN_DRAG && Math.abs(ended.clientY - origin.y) < MIN_DRAG) this.clear();
      else this.region = this.toCanvas(origin, ended);
      if (this.region && (this.region.width < 1 || this.region.height < 1)) this.clear();
    };
    this.stage.addEventListener('pointermove', move);
    this.stage.addEventListener('pointerup', end);
    this.stage.addEventListener('pointercancel', cancel);
  }

  private show(origin: { x: number; y: number }, at: PointerEvent): void {
    const stage = this.stage.getBoundingClientRect();
    const left = Math.min(origin.x, at.clientX) - stage.left;
    const top = Math.min(origin.y, at.clientY) - stage.top;
    Object.assign(this.box.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.abs(at.clientX - origin.x)}px`,
      height: `${Math.abs(at.clientY - origin.y)}px`,
    });
    this.box.hidden = false;
  }

  /** From window coordinates to canvas pixels, kept inside the drawing. */
  private toCanvas(a: { x: number; y: number }, b: { clientX: number; clientY: number }): Region {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const clampX = (x: number): number => Math.min(this.canvas.width, Math.max(0, Math.round((x - rect.left) * scaleX)));
    const clampY = (y: number): number => Math.min(this.canvas.height, Math.max(0, Math.round((y - rect.top) * scaleY)));
    const x0 = clampX(Math.min(a.x, b.clientX));
    const x1 = clampX(Math.max(a.x, b.clientX));
    const y0 = clampY(Math.min(a.y, b.clientY));
    const y1 = clampY(Math.max(a.y, b.clientY));
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
}

/** The drawing, or a region of it, encoded as PNG or JPEG. */
export async function captureImage(canvas: HTMLCanvasElement, region: Region | undefined, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const area = region ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
  const copy = new OffscreenCanvas(area.width, area.height);
  const context = copy.getContext('2d')!;
  context.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height);
  const blob = await copy.convertToBlob({ type, quality: 0.92 });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Prints a picture through the system's print dialog. */
export async function printImage(png: Uint8Array): Promise<void> {
  const url = URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
  const image = document.createElement('img');
  image.className = 'print-sheet print-image';
  image.src = url;
  try {
    await image.decode();
    document.body.append(image);
    document.body.classList.add('printing');
    window.print();
  } finally {
    document.body.classList.remove('printing');
    image.remove();
    URL.revokeObjectURL(url);
  }
}

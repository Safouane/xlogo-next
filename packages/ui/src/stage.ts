// SPDX-License-Identifier: Apache-2.0
import type { ControlView } from '@xlogo-next/core';
import type { DisplaySnapshot, DisplayTable, Rgb, SharedSurface, TurtleView } from '@xlogo-next/graphics';
import type { FrameStats } from '@xlogo-next/host-api';
import { createTurtleElement } from './turtle-shapes';

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!;
}

interface Recording {
  startedAt: number;
  lastFrameAt: number;
  intervals: number[];
  blitMs: number[];
  animationFrames: number;
  presented: number;
  publishesAtStart: number;
}

const SVG = 'http://www.w3.org/2000/svg';
const css = (rgb: Rgb): string => `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
/** Space kept around the drawing inside the stage, in CSS pixels. */
const MARGIN = 4;
/** Limits of the interface's own zoom, in CSS pixels per step. */
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 16;

export interface StageSources {
  readonly surface: () => SharedSurface;
  readonly display: () => DisplayTable;
}

/** One turtle on the stage, with what it was last drawn with. */
interface TurtleMark {
  readonly element: SVGSVGElement;
  shape: number;
  size: number;
  active: boolean;
  transform: string;
  visible: boolean;
}

/**
 * The drawing area of the window. Each display frame it copies published
 * pixels to the drawing canvas. Each turtle is a small element of its own,
 * and grid and axes go on an SVG overlay that is shown only while one of
 * them is. Anything as large as the stage on top of the drawing gets its own
 * GPU layer, and a stage-sized overlay cost 15 to 20 MB that the 2D memory
 * budget cannot spare. It reports the zoom and the visible zone back to the
 * engine (6.3).
 */
export class Stage {
  private context!: CanvasRenderingContext2D;
  private image!: ImageData;
  private surface!: SharedSurface;
  private readonly gridPath: SVGPathElement;
  private readonly axisPath: SVGPathElement;
  private readonly turtleLayer: HTMLElement;
  private readonly marks = new Map<number, TurtleMark>();
  private guidesKey = '';
  /** CSS pixels per step. */
  private scale = 1;
  /** Undefined while the drawing is fitted to the window; set by `setzoom`. */
  private fixedZoom: number | undefined;
  private logicalWidth = 1000;
  private logicalHeight = 1000;
  private originX = 0;
  private originY = 0;
  private recording: Recording | undefined;
  private frameWaiters: (() => void)[] = [];
  private lastAnimation = false;
  /** Called when animation mode starts or ends, to show or hide the camera icon. */
  onAnimationChange: (on: boolean) => void = () => {};
  /** The on-screen controls of section 6.17, by identifier. */
  private readonly controls = new Map<string, { element: HTMLButtonElement | HTMLSelectElement; view: ControlView; transform: string }>();
  /** A control was clicked: a button (index 0), or a menu item chosen. */
  onControl: (id: string, index: number) => void = () => {};

  constructor(
    private readonly scroller: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly overlay: SVGSVGElement,
    private readonly sources: StageSources,
  ) {
    this.gridPath = this.add('path');
    this.axisPath = this.add('path');
    this.turtleLayer = overlay.parentElement!;
    overlay.style.display = 'none';
    for (const path of [this.gridPath, this.axisPath]) {
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-width', '1');
      path.setAttribute('shape-rendering', 'crispEdges');
    }
    this.setSurface(sources.surface());
    new ResizeObserver(() => this.layout()).observe(scroller);
    scroller.addEventListener('scroll', () => this.reportView(), { passive: true });
    requestAnimationFrame(this.frame);
  }

  private add<K extends 'path'>(name: K): SVGElementTagNameMap[K] {
    const element = document.createElementNS(SVG, name);
    this.overlay.append(element);
    return element;
  }

  /** Takes a new pixel buffer, after `setscreensize`. */
  setSurface(surface: SharedSurface): void {
    this.surface = surface;
    this.canvas.width = surface.width;
    this.canvas.height = surface.height;
    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('The drawing area could not start.');
    this.context = context;
    this.image = context.createImageData(surface.width, surface.height);
    this.layout();
  }

  /**
   * Zooms by a factor from the toolbar or Ctrl+wheel (section 7.1), keeping
   * the drawing point under the pointer, or the centre, where it is. The
   * zoom then stays fixed, as after `setzoom`.
   */
  zoomBy(factor: number, clientX?: number, clientY?: number): void {
    const before = this.scale;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, before * factor));
    if (next === before) return;
    const stage = this.scroller.getBoundingClientRect();
    const x = (clientX ?? stage.left + stage.width / 2) - stage.left;
    const y = (clientY ?? stage.top + stage.height / 2) - stage.top;
    const logicalX = (x - this.originX) / before;
    const logicalY = (y - this.originY) / before;
    this.fixedZoom = next;
    this.layout();
    this.scroller.scrollLeft += this.originX - (x - logicalX * next);
    this.scroller.scrollTop += this.originY - (y - logicalY * next);
    this.reportView();
  }

  /**
   * Shows these on-screen controls, and only these (6.17). They are real
   * buttons and lists above the drawing, placed at drawing coordinates, so
   * they move with zoom and scrolling. They keep their normal size when the
   * drawing is shrunk to fit the window, where scaled down they would be
   * unreadable, and grow when it is zoomed in. Captures of the drawing leave
   * them out.
   */
  setControls(views: readonly ControlView[]): void {
    const wanted = new Set(views.map((view) => view.id));
    for (const [id, control] of this.controls) {
      if (wanted.has(id)) continue;
      control.element.remove();
      this.controls.delete(id);
    }
    for (const view of views) {
      const old = this.controls.get(view.id);
      if (old && old.view.kind === view.kind && old.view.caption === view.caption && old.view.items.join('\n') === view.items.join('\n')) {
        old.view = view;
        continue;
      }
      old?.element.remove();
      const element = view.kind === 'button' ? this.makeButton(view) : this.makeMenu(view);
      this.turtleLayer.append(element);
      this.controls.set(view.id, { element, view, transform: '' });
    }
    this.placeControls();
  }

  private makeButton(view: ControlView): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button logo-control';
    button.dir = 'auto';
    button.textContent = view.caption;
    button.dataset.control = view.id;
    button.addEventListener('click', () => this.onControl(view.id, 0));
    return button;
  }

  private makeMenu(view: ControlView): HTMLSelectElement {
    const select = document.createElement('select');
    select.className = 'logo-control';
    select.dir = 'auto';
    select.dataset.control = view.id;
    select.setAttribute('aria-label', view.id);
    // The identifier shows until an item is chosen, so that choosing any item, the first too, is a change.
    const placeholder = new Option(view.id, '', true, true);
    placeholder.disabled = true;
    placeholder.hidden = true;
    select.append(placeholder, ...view.items.map((item, index) => new Option(item, String(index))));
    select.addEventListener('change', () => this.onControl(view.id, Number(select.value)));
    return select;
  }

  /** Each control's upper-left corner at its drawing point; the drawing's upper-left corner by default. */
  private placeControls(): void {
    for (const control of this.controls.values()) {
      const [x, y] = control.view.position ?? [-this.logicalWidth / 2, this.logicalHeight / 2];
      const left = (this.originX + x * this.scale).toFixed(1);
      const top = (this.originY - y * this.scale).toFixed(1);
      const transform = `translate(${left}px, ${top}px) scale(${Math.max(1, this.scale).toFixed(4)})`;
      if (transform === control.transform) continue;
      control.element.style.transform = transform;
      control.transform = transform;
    }
  }

  /** A point of the window in drawing coordinates, for `mouseposition` (6.16). */
  drawingPoint(clientX: number, clientY: number): readonly [number, number] {
    const stage = this.scroller.getBoundingClientRect();
    return [(clientX - stage.left - this.originX) / this.scale, (this.originY - (clientY - stage.top)) / this.scale];
  }

  /** Resolves after the next display frame has been presented. */
  nextFrame(): Promise<void> {
    return new Promise((resolve) => this.frameWaiters.push(resolve));
  }

  startRecording(): void {
    const now = performance.now();
    this.recording = {
      startedAt: now,
      lastFrameAt: now,
      intervals: [],
      blitMs: [],
      animationFrames: 0,
      presented: 0,
      publishesAtStart: this.surface.publishCount,
    };
  }

  stopRecording(): FrameStats {
    const recording = this.recording;
    if (!recording) throw new Error('Frame recording was not started.');
    this.recording = undefined;
    const seconds = (performance.now() - recording.startedAt) / 1000;
    const intervals = recording.intervals.slice().sort((a, b) => a - b);
    const blits = recording.blitMs;
    const median = percentile(intervals, 0.5);
    return {
      seconds,
      animationFrames: recording.animationFrames,
      presentedFrames: recording.presented,
      refreshHz: median > 0 ? 1000 / median : 0,
      presentedFps: recording.presented / seconds,
      frameMsP50: median,
      frameMsP95: percentile(intervals, 0.95),
      frameMsP99: percentile(intervals, 0.99),
      framesOver33Ms: intervals.filter((value) => value > 33.4).length,
      blitMsMean: blits.length === 0 ? 0 : blits.reduce((sum, value) => sum + value, 0) / blits.length,
      blitMsMax: blits.length === 0 ? 0 : Math.max(...blits),
      workerPublishes: this.surface.publishCount - recording.publishesAtStart,
    };
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const recording = this.recording;
    if (recording) {
      recording.intervals.push(now - recording.lastFrameAt);
      recording.lastFrameAt = now;
      recording.animationFrames++;
    }
    const surface = this.sources.surface();
    if (surface !== this.surface) this.setSurface(surface);
    const before = performance.now();
    const presented = this.blit();
    if (presented && recording) {
      recording.presented++;
      recording.blitMs.push(performance.now() - before);
    }
    const display = this.sources.display();
    const snapshot = display.read();
    // The size first, so that a zoom requested after `setscreensize` reports the right zone.
    if (snapshot && snapshot.logicalWidth > 0 && (snapshot.logicalWidth !== this.logicalWidth || snapshot.logicalHeight !== this.logicalHeight)) {
      this.logicalWidth = snapshot.logicalWidth;
      this.logicalHeight = snapshot.logicalHeight;
      this.layout();
    }
    const requested = display.takeRequestedZoom();
    if (requested !== undefined) {
      if (!Number.isNaN(requested.zoom)) this.fixedZoom = requested.zoom;
      this.layout();
      display.zoomApplied(requested.request);
    }
    if (snapshot) {
      this.updateGuides(snapshot);
      this.updateTurtles(snapshot);
      if (snapshot.animation !== this.lastAnimation) {
        this.lastAnimation = snapshot.animation;
        this.onAnimationChange(snapshot.animation);
      }
    }
    if (this.frameWaiters.length > 0) {
      const waiters = this.frameWaiters;
      this.frameWaiters = [];
      for (const waiter of waiters) waiter();
    }
  };

  private blit(): boolean {
    const rect = this.surface.takeDirty();
    if (!rect) return false;
    const { width } = this.surface;
    const source = this.surface.bytes;
    const target = this.image.data;
    const rowBytes = (rect.x1 - rect.x0) * 4;
    if (rect.x0 === 0 && rect.x1 === width) {
      const start = rect.y0 * width * 4;
      target.set(source.subarray(start, rect.y1 * width * 4), start);
    } else {
      for (let y = rect.y0; y < rect.y1; y++) {
        const start = (y * width + rect.x0) * 4;
        target.set(source.subarray(start, start + rowBytes), start);
      }
    }
    this.context.putImageData(this.image, 0, 0, rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    return true;
  }

  /**
   * Sizes the drawing for the zoom: fitted to the stage until `setzoom` fixes
   * it. The stage scrolls only when the drawing is larger than it, since a
   * scrolling area costs memory in the GPU process.
   */
  private layout(): void {
    const availableWidth = Math.max(1, this.scroller.clientWidth - 2 * MARGIN);
    const availableHeight = Math.max(1, this.scroller.clientHeight - 2 * MARGIN);
    this.scale = this.fixedZoom ?? Math.min(availableWidth / this.logicalWidth, availableHeight / this.logicalHeight);
    const width = this.logicalWidth * this.scale;
    const height = this.logicalHeight * this.scale;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    // Centred while it fits; from its top-left corner, scrollable, once it does not.
    const fits = width <= availableWidth && height <= availableHeight;
    this.scroller.style.overflow = fits ? 'hidden' : 'auto';
    (this.canvas.parentElement as HTMLElement).style.margin = fits ? 'auto' : '0';
    this.overlay.setAttribute('width', String(this.scroller.clientWidth));
    this.overlay.setAttribute('height', String(this.scroller.clientHeight));
    this.reportView();
  }

  /** Writes the zoom and the visible zone in drawing coordinates, for `zoom` and `zonesize`. */
  private reportView(): void {
    const stage = this.scroller.getBoundingClientRect();
    const drawing = this.canvas.getBoundingClientRect();
    this.originX = drawing.left - stage.left + (this.logicalWidth / 2) * this.scale;
    this.originY = drawing.top - stage.top + (this.logicalHeight / 2) * this.scale;
    const width = this.scroller.clientWidth;
    const height = this.scroller.clientHeight;
    const zone: [number, number, number, number] = [
      -this.originX / this.scale,
      this.originY / this.scale,
      (width - this.originX) / this.scale,
      -(height - this.originY) / this.scale,
    ];
    this.sources.display().setView(this.scale, zone);
    this.placeControls();
  }

  /** Grid and axes, redrawn only when they or the layout change. */
  private updateGuides(snapshot: DisplaySnapshot): void {
    const { grid, xAxis, yAxis } = snapshot;
    const key = [grid?.join(','), css(snapshot.gridColor), xAxis, yAxis, css(snapshot.axisColor), this.scale, this.originX, this.originY].join('|');
    if (key === this.guidesKey) return;
    this.guidesKey = key;
    this.overlay.style.display = grid || xAxis !== undefined || yAxis !== undefined ? '' : 'none';
    const { originX, originY, scale } = this;
    const halfWidth = this.logicalWidth / 2;
    const halfHeight = this.logicalHeight / 2;
    const left = originX - halfWidth * scale;
    const right = originX + halfWidth * scale;
    const top = originY - halfHeight * scale;
    const bottom = originY + halfHeight * scale;
    const at = (value: number): number => Math.round(value) + 0.5;
    /** Offsets from the origin, both ways, up to the edge. */
    const steps = (step: number, limit: number): number[] => {
      const result: number[] = [];
      for (let offset = 0; offset <= limit && result.length < 2000; offset += step) result.push(offset, -offset);
      return result;
    };

    let gridData = '';
    if (grid) {
      for (const offset of steps(grid[0], halfWidth)) gridData += `M${at(originX + offset * scale)} ${top}V${bottom}`;
      for (const offset of steps(grid[1], halfHeight)) gridData += `M${left} ${at(originY + offset * scale)}H${right}`;
    }
    this.gridPath.setAttribute('d', gridData);
    this.gridPath.setAttribute('stroke', css(snapshot.gridColor));

    let axisData = '';
    const tick = 4;
    if (xAxis !== undefined) {
      const y = at(originY);
      axisData += `M${left} ${y}H${right}`;
      for (const offset of steps(xAxis, halfWidth)) axisData += `M${at(originX + offset * scale)} ${y - tick}v${2 * tick}`;
    }
    if (yAxis !== undefined) {
      const x = at(originX);
      axisData += `M${x} ${top}V${bottom}`;
      for (const offset of steps(yAxis, halfHeight)) axisData += `M${x - tick} ${at(originY + offset * scale)}h${2 * tick}`;
    }
    this.axisPath.setAttribute('d', axisData);
    this.axisPath.setAttribute('stroke', css(snapshot.axisColor));
  }

  /** Turtles, each moved or redrawn only when it changes. */
  private updateTurtles(snapshot: DisplaySnapshot): void {
    const size = Math.round(Math.min(64, Math.max(14, 22 * this.scale)));
    const seen = new Set<number>();
    for (const turtle of snapshot.turtles) {
      seen.add(turtle.id);
      this.updateTurtle(turtle, size, turtle.id === snapshot.active);
    }
    for (const [id, mark] of this.marks) {
      if (!seen.has(id)) {
        mark.element.remove();
        this.marks.delete(id);
      }
    }
  }

  private updateTurtle(turtle: TurtleView, size: number, active: boolean): void {
    let mark = this.marks.get(turtle.id);
    if (!mark) {
      const element = document.createElementNS(SVG, 'svg');
      element.classList.add('turtle');
      this.turtleLayer.append(element);
      mark = { element, shape: -1, size: 0, active, transform: '', visible: true };
      this.marks.set(turtle.id, mark);
    }
    if (mark.shape !== turtle.shape || mark.size !== size || mark.active !== active) {
      mark.element.setAttribute('width', String(size));
      mark.element.setAttribute('height', String(size));
      mark.element.setAttribute('viewBox', `${-size / 2} ${-size / 2} ${size} ${size}`);
      mark.element.replaceChildren(createTurtleElement(turtle.shape, size, active));
      mark.shape = turtle.shape;
      mark.size = size;
      mark.active = active;
    }
    if (mark.visible !== turtle.visible) {
      mark.element.style.display = turtle.visible ? '' : 'none';
      mark.visible = turtle.visible;
    }
    const x = (this.originX + turtle.x * this.scale - size / 2).toFixed(1);
    const y = (this.originY - turtle.y * this.scale - size / 2).toFixed(1);
    const transform = `translate(${x}px, ${y}px) rotate(${turtle.heading.toFixed(2)}deg)`;
    if (transform !== mark.transform) {
      mark.element.style.transform = transform;
      mark.transform = transform;
    }
  }
}

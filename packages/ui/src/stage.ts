// SPDX-License-Identifier: Apache-2.0
import type { FrameStats } from '@xlogo-next/host-api';
import type { SharedSurface } from '@xlogo-next/graphics';

const LOGICAL_SIZE = 1000;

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

/** Copies published pixels to the visible canvas once per display frame. */
export class Stage {
  private readonly context: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private cssScale = 1;
  private recording: Recording | undefined;
  private frameWaiters: (() => void)[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly turtle: HTMLElement,
    private readonly surface: SharedSurface,
  ) {
    canvas.width = surface.width;
    canvas.height = surface.height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('The drawing area could not start.');
    this.context = context;
    this.image = context.createImageData(surface.width, surface.height);
    new ResizeObserver(() => this.fit()).observe(container);
    this.fit();
    requestAnimationFrame(this.frame);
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
    const before = performance.now();
    const presented = this.blit();
    if (presented && recording) {
      recording.presented++;
      recording.blitMs.push(performance.now() - before);
    }
    this.moveTurtle();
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

  private moveTurtle(): void {
    const pose = this.surface.readTurtle();
    if (!pose.visible) {
      this.turtle.style.visibility = 'hidden';
      return;
    }
    this.turtle.style.visibility = 'visible';
    const bounds = this.canvas;
    const x = bounds.offsetLeft + (pose.x + LOGICAL_SIZE / 2) * this.cssScale;
    const y = bounds.offsetTop + (LOGICAL_SIZE / 2 - pose.y) * this.cssScale;
    this.turtle.style.transform = `translate(${x}px, ${y}px) rotate(${pose.heading}deg)`;
  }

  /** The drawing opens fitted to the window, since 1000 by 1000 does not fit on the target laptops. */
  private fit(): void {
    const size = Math.max(1, Math.min(this.container.clientWidth, this.container.clientHeight) - 8);
    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.cssScale = size / LOGICAL_SIZE;
  }
}

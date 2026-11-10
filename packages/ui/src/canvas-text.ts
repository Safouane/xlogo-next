// SPDX-License-Identifier: Apache-2.0
import type { FontSpec, Justify, TextMask, TextRenderer } from '@xlogo-next/graphics';

/**
 * Label text drawn with the system's font rendering on an `OffscreenCanvas`
 * in the engine worker (section 4.1). The drawing then composites the
 * coverage into its own pixels, in the pen colour.
 */
export class CanvasTextRenderer implements TextRenderer {
  /** Created on first use, so a program without labels never starts a canvas. */
  private context: OffscreenCanvasRenderingContext2D | undefined;

  private get measuring(): OffscreenCanvasRenderingContext2D {
    return (this.context ??= new OffscreenCanvas(1, 1).getContext('2d')!);
  }

  private static css(font: FontSpec): string {
    return `${font.size}px "${font.family.replace(/"/g, '')}", sans-serif`;
  }

  measure(text: string, font: FontSpec): number {
    this.measuring.font = CanvasTextRenderer.css(font);
    return Math.round(this.measuring.measureText(text).width);
  }

  render(text: string, font: FontSpec, angle: number, justify: Justify): TextMask {
    const css = CanvasTextRenderer.css(font);
    this.measuring.font = css;
    const metrics = this.measuring.measureText(text);
    const textWidth = Math.max(1, Math.ceil(metrics.width));
    const ascent = Math.ceil(metrics.fontBoundingBoxAscent || font.size * 0.8);
    const descent = Math.ceil(metrics.fontBoundingBoxDescent || font.size * 0.2);
    // The anchor, relative to the text's left end and baseline (6.4: h 0 left, 1 centre, 2 right; v 0 bottom, 1 centre, 2 top).
    const anchorX = (justify[0] / 2) * textWidth;
    const anchorY = justify[1] === 0 ? 0 : justify[1] === 1 ? -(ascent - descent) / 2 : -ascent;
    // A square big enough for the text turned any way around the anchor.
    const reach = Math.ceil(Math.hypot(textWidth, ascent + descent) + 2);
    const size = reach * 2;
    const canvas = new OffscreenCanvas(size, size);
    const context = canvas.getContext('2d')!;
    context.font = css;
    context.fillStyle = '#000';
    context.textBaseline = 'alphabetic';
    context.translate(reach, reach);
    context.rotate((angle * Math.PI) / 180);
    context.fillText(text, -anchorX, -anchorY);
    const pixels = context.getImageData(0, 0, size, size).data;
    const alpha = new Uint8Array(size * size);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3]!;
    return { width: size, height: size, anchorX: reach, anchorY: reach, alpha };
  }
}

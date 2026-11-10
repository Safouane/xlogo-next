// SPDX-License-Identifier: Apache-2.0

/**
 * Text on the drawing (section 6.4) may use the system's font rendering
 * (section 4.1), so it comes through this interface: an `OffscreenCanvas`
 * implementation in the engine worker, a simple one in tests.
 */
export interface FontSpec {
  readonly family: string;
  /** Size in device pixels. */
  readonly size: number;
}

/** Horizontal: 0 left, 1 centre, 2 right. Vertical: 0 bottom, 1 centre, 2 top. */
export type Justify = readonly [number, number];

/** The coverage of rendered text, with the point that goes at the turtle. */
export interface TextMask {
  readonly width: number;
  readonly height: number;
  /** Where the turtle's position falls inside the mask. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** One coverage value from 0 to 255 per pixel, row by row. */
  readonly alpha: Uint8Array | Uint8ClampedArray;
}

export interface TextRenderer {
  /** Width of the text in device pixels. */
  measure(text: string, font: FontSpec): number;
  /** Renders the text turned clockwise by `angle` degrees, anchored as `justify` says. */
  render(text: string, font: FontSpec, angle: number, justify: Justify): TextMask;
}

/**
 * A renderer for tests and for engines without fonts: every character is a
 * solid box 0.6 em wide and 0.7 em tall, unrotated. Deterministic everywhere.
 */
export class BoxTextRenderer implements TextRenderer {
  measure(text: string, font: FontSpec): number {
    return Math.round(text.length * font.size * 0.6);
  }

  render(text: string, font: FontSpec, _angle: number, justify: Justify): TextMask {
    const width = Math.max(1, this.measure(text, font));
    const height = Math.max(1, Math.round(font.size * 0.7));
    const alpha = new Uint8Array(width * height).fill(text === '' ? 0 : 255);
    return { width, height, anchorX: (justify[0] / 2) * width, anchorY: height - (justify[1] / 2) * height, alpha };
  }
}

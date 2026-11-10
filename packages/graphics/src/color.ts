// SPDX-License-Identifier: Apache-2.0

/** A colour as red, green and blue from 0 to 255. */
export type Rgb = readonly [number, number, number];

/** Pixels are stored as little-endian RGBA, which is how canvas `ImageData` lays them out. */
export function packColor(r: number, g: number, b: number): number {
  return ((255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
}

export function packRgb(rgb: Rgb): number {
  return packColor(rgb[0], rgb[1], rgb[2]);
}

export function unpackColor(pixel: number): Rgb {
  return [pixel & 255, (pixel >>> 8) & 255, (pixel >>> 16) & 255];
}

/** Clamps and rounds each component, as a colour input does. */
export function clampRgb(r: number, g: number, b: number): Rgb {
  const channel = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));
  return [channel(r), channel(g), channel(b)];
}

/** The 17 indexed colours of section 4.4, in index order, with their command names. */
export const NAMED_COLORS: readonly { readonly name: string; readonly rgb: Rgb }[] = [
  { name: 'black', rgb: [0, 0, 0] },
  { name: 'red', rgb: [255, 0, 0] },
  { name: 'green', rgb: [0, 255, 0] },
  { name: 'yellow', rgb: [255, 255, 0] },
  { name: 'blue', rgb: [0, 0, 255] },
  { name: 'magenta', rgb: [255, 0, 255] },
  { name: 'cyan', rgb: [0, 255, 255] },
  { name: 'white', rgb: [255, 255, 255] },
  { name: 'gray', rgb: [128, 128, 128] },
  { name: 'lightgray', rgb: [192, 192, 192] },
  { name: 'darkred', rgb: [128, 0, 0] },
  { name: 'darkgreen', rgb: [0, 128, 0] },
  { name: 'darkblue', rgb: [0, 0, 128] },
  { name: 'orange', rgb: [255, 200, 0] },
  { name: 'pink', rgb: [255, 175, 175] },
  { name: 'purple', rgb: [128, 0, 255] },
  { name: 'brown', rgb: [153, 102, 0] },
];

/** Mixes `over` onto `under` with the given coverage from 0 to 1. */
export function blend(under: number, over: number, coverage: number): number {
  if (coverage >= 1) return over;
  const keep = 1 - coverage;
  const r = Math.round((under & 255) * keep + (over & 255) * coverage);
  const g = Math.round(((under >>> 8) & 255) * keep + ((over >>> 8) & 255) * coverage);
  const b = Math.round(((under >>> 16) & 255) * keep + ((over >>> 16) & 255) * coverage);
  return packColor(r, g, b);
}

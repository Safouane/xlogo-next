// SPDX-License-Identifier: Apache-2.0
import { deflateSync, inflateSync } from 'node:zlib';

/**
 * A small PNG codec for the image tests, written for the project. It writes
 * 8-bit RGBA and reads 8-bit RGB or RGBA, non-interlaced, with all five row
 * filters, which covers images captured from other programs.
 */

export interface PngImage {
  readonly width: number;
  readonly height: number;
  /** RGBA bytes, row by row. */
  readonly data: Uint8Array;
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(image: PngImage): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = image.width * 4;
  const raw = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(image.data.buffer, image.data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}

export function decodePng(file: Uint8Array): PngImage {
  const bytes = Buffer.from(file);
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG file');
  let width = 0;
  let height = 0;
  let colorType = 0;
  const parts: Buffer[] = [];
  for (let offset = 8; offset < bytes.length; ) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('Only 8-bit, non-interlaced PNG is supported');
      colorType = data[9]!;
      if (colorType !== 2 && colorType !== 6) throw new Error('Only RGB and RGBA PNG are supported');
    } else if (type === 'IDAT') {
      parts.push(data);
    }
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(parts));
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const source = y * (stride + 1) + 1;
    const target = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? rows[target + x - channels]! : 0;
      const up = y > 0 ? rows[target - stride + x]! : 0;
      const upLeft = y > 0 && x >= channels ? rows[target - stride + x - channels]! : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predictor = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      rows[target + x] = (raw[source + x]! + predictor) & 255;
    }
  }
  if (channels === 4) return { width, height, data: rows };
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < rows.length; i += 3, j += 4) {
    data[j] = rows[i]!;
    data[j + 1] = rows[i + 1]!;
    data[j + 2] = rows[i + 2]!;
    data[j + 3] = 255;
  }
  return { width, height, data };
}

export interface Comparison {
  readonly sameSize: boolean;
  /** Pixels that differ beyond the tolerance with no close match in their neighbourhood. */
  readonly mismatched: number;
  readonly total: number;
}

/**
 * Compares two images perceptually (section 12.5). A pixel counts as
 * mismatched only if no pixel within one step in the other image is within
 * `tolerance` on every channel, so smoothed edges and one-pixel shifts pass.
 */
export function compareImages(actual: PngImage, expected: PngImage, tolerance = 48): Comparison {
  if (actual.width !== expected.width || actual.height !== expected.height) {
    return { sameSize: false, mismatched: actual.width * actual.height, total: actual.width * actual.height };
  }
  const { width, height } = actual;
  const close = (a: Uint8Array, ai: number, b: Uint8Array, bi: number): boolean =>
    Math.abs(a[ai]! - b[bi]!) <= tolerance && Math.abs(a[ai + 1]! - b[bi + 1]!) <= tolerance && Math.abs(a[ai + 2]! - b[bi + 2]!) <= tolerance;
  const matchesNearby = (a: Uint8Array, b: Uint8Array, x: number, y: number): boolean => {
    const index = (y * width + x) * 4;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (close(a, index, b, (ny * width + nx) * 4)) return true;
      }
    }
    return false;
  };
  let mismatched = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      if (close(actual.data, index, expected.data, index)) continue;
      if (!matchesNearby(actual.data, expected.data, x, y) || !matchesNearby(expected.data, actual.data, x, y)) mismatched++;
    }
  }
  return { sameSize: true, mismatched, total: width * height };
}

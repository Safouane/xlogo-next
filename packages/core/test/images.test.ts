// SPDX-License-Identifier: Apache-2.0
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { session } from './harness';
import { compareImages, decodePng, encodePng } from './png';

/**
 * Image tests (section 12.5): each project-written program in
 * `test-data/programs/graphics` is run on a 1000 by 1000 drawing at ratio 1
 * and compared with its reference image. The current references were made by
 * this engine and checked by eye (decision D1); captured old-XLogo images
 * replace them when the specifier commits them.
 *
 * `UPDATE_REFERENCE_IMAGES=1 pnpm test` writes the references afresh.
 */

const root = join(import.meta.dirname, '../../../test-data');
const programs = join(root, 'programs/graphics');
const references = join(root, 'reference-images/graphics');
const update = process.env.UPDATE_REFERENCE_IMAGES === '1';
/** A captured image may differ in this share of pixels, beyond smoothing and one-pixel shifts. */
const ALLOWED_MISMATCH = 0.001;

const names = readdirSync(programs)
  .filter((file) => file.endsWith('.logo'))
  .map((file) => file.slice(0, -'.logo'.length))
  .sort();

describe('graphics reference images', () => {
  it('has a program corpus', () => {
    expect(names.length).toBeGreaterThanOrEqual(40);
  });

  it.each(names)('%s', (name) => {
    const engine = session();
    engine.run(readFileSync(join(programs, `${name}.logo`), 'utf8'));
    const raster = engine.host.memory.raster;
    const actual = { width: raster.width, height: raster.height, data: new Uint8Array(raster.pixels.buffer.slice(0)) };
    const imageFile = join(references, `${name}.png`);
    const historyFile = join(references, `${name}.txt`);
    if (update) {
      mkdirSync(references, { recursive: true });
      writeFileSync(imageFile, encodePng(actual));
      if (engine.host.history !== '') writeFileSync(historyFile, engine.host.history);
      return;
    }
    expect(existsSync(imageFile), `${name}.png is missing; run with UPDATE_REFERENCE_IMAGES=1`).toBe(true);
    const result = compareImages(actual, decodePng(readFileSync(imageFile)));
    expect(result.sameSize, 'image size').toBe(true);
    expect(result.mismatched, `${result.mismatched} of ${result.total} pixels differ`).toBeLessThanOrEqual(result.total * ALLOWED_MISMATCH);
    expect(engine.host.history).toBe(existsSync(historyFile) ? readFileSync(historyFile, 'utf8') : '');
  });
});

describe('the image comparison', () => {
  const blank = (): Uint8Array => new Uint8Array(10 * 10 * 4).fill(255);

  it('accepts a one-pixel shift and rejects a missing line', () => {
    const line = (column: number): Uint8Array => {
      const data = blank();
      for (let y = 0; y < 10; y++) data.fill(0, (y * 10 + column) * 4, (y * 10 + column) * 4 + 3);
      return data;
    };
    expect(compareImages({ width: 10, height: 10, data: line(4) }, { width: 10, height: 10, data: line(5) }).mismatched).toBe(0);
    expect(compareImages({ width: 10, height: 10, data: line(4) }, { width: 10, height: 10, data: blank() }).mismatched).toBe(10);
  });

  it('round-trips through the PNG codec', () => {
    const data = new Uint8Array(3 * 2 * 4).map((_, i) => (i * 37) % 256);
    const image = decodePng(encodePng({ width: 3, height: 2, data }));
    expect([image.width, image.height]).toEqual([3, 2]);
    expect([...image.data]).toEqual([...data]);
  });
});

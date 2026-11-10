// SPDX-License-Identifier: Apache-2.0

/**
 * The 7 turtle shapes of `setshape` (section 6.2), as SVG for the stage's
 * overlay. Shape 0, the triangle, is a path drawn here. Shapes 1 to 6 are SVG
 * files loaded by number: the current ones are placeholders that the artwork
 * track replaces without code changes (decision D5, section 11). Every shape
 * points up at heading 0 and turns about its centre.
 */
const SVG = 'http://www.w3.org/2000/svg';

const SHAPE_FILES: readonly string[] = [1, 2, 3, 4, 5, 6].map((n) => new URL(`./turtles/shape-${n}.svg`, import.meta.url).href);

/** A turtle element for the overlay, `size` CSS pixels tall, centred on its origin. */
export function createTurtleElement(shape: number, size: number, active: boolean): SVGElement {
  const href = shape >= 1 && shape <= 6 ? SHAPE_FILES[shape - 1] : undefined;
  if (href) {
    const image = document.createElementNS(SVG, 'image');
    image.setAttribute('href', href);
    image.setAttribute('x', String(-size / 2));
    image.setAttribute('y', String(-size / 2));
    image.setAttribute('width', String(size));
    image.setAttribute('height', String(size));
    return image;
  }
  const half = size / 2;
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', `M0 ${-half} L${half * 0.8} ${half} L0 ${half * 0.55} L${-half * 0.8} ${half} Z`);
  path.setAttribute('fill', active ? '#1f7a5c' : '#5d7f73');
  path.setAttribute('fill-opacity', '0.9');
  path.setAttribute('stroke', '#0f3d2e');
  path.setAttribute('stroke-width', '1');
  return path;
}

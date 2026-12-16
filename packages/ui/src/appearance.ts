// SPDX-License-Identifier: Apache-2.0
import type { Rgb } from '@xlogo-next/core';
import type { DrawingDefaults } from '@xlogo-next/graphics';
import type { HighlightKind, Settings } from '@xlogo-next/host-api';

const rgbOf = (hex: string): Rgb => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as unknown as Rgb;

/** The drawing defaults of section 4.3, as the preferences set them (8.2). */
export function drawingDefaults(settings: Settings): DrawingDefaults {
  return {
    penColor: rgbOf(settings.penColor),
    screenColor: rgbOf(settings.screenColor),
    penShape: settings.penShape,
    quality: settings.drawingQuality,
    turtlesMax: settings.maxTurtles,
    turtleShape: settings.turtleShape,
    width: settings.drawingWidth,
    height: settings.drawingHeight,
    grid: settings.gridShown ? settings.gridSize : undefined,
    gridColor: rgbOf(settings.gridColor),
    axes: settings.axesShown ? settings.axisStep : undefined,
    axisColor: rgbOf(settings.axisColor),
    maxPenWidth: settings.maxPenWidth,
  };
}

/**
 * The border patterns of section 11: small tiles drawn for XLogo-Next, in a
 * neutral grey that reads on light and dark stages alike.
 */
const TILE = 'stroke="#8a94a3" stroke-opacity="0.45" fill="none" stroke-width="1.5"';
const FILL = 'fill="#8a94a3" fill-opacity="0.35"';
export const BORDER_TILES: readonly string[] = [
  `<circle cx="12" cy="12" r="2" ${FILL}/>`,
  `<path d="M0 12h24M12 0v24" ${TILE}/>`,
  `<path d="M-6 6 6-6M0 24 24 0M18 30 30 18" ${TILE}/>`,
  `<path d="M0 0h12v12H0zM12 12h12v12H12z" ${FILL}/>`,
  `<path d="M0 12c3-5 9-5 12 0s9 5 12 0" ${TILE}/>`,
  `<path d="M12 5 19 18H5z" ${TILE}/>`,
  `<path d="M6 2h12l6 10-6 10H6L0 12z" ${TILE}/>`,
  `<path d="M12 7v10M7 12h10" ${TILE}/>`,
];

export const borderTileUrl = (pattern: number): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${BORDER_TILES[pattern] ?? BORDER_TILES[0]}</svg>`)}")`;

const CODE_FONTS = '"Cascadia Mono", Consolas, monospace';

/** Which CSS colour tokens each highlight kind of the preferences sets. */
const HIGHLIGHT_TOKENS: Readonly<Record<HighlightKind, readonly string[]>> = {
  command: ['command'],
  comment: ['comment'],
  bracket: ['bracket'],
  operand: ['word', 'variable', 'number'],
};

/**
 * Applies the look the preferences describe: the font of the history,
 * command line and editor, the highlight colours and styles, and the border
 * around the drawing. A colour left empty keeps the theme's own.
 */
export function applyAppearance(settings: Settings, stage: HTMLElement, borderImage: string | undefined): void {
  const root = document.documentElement.style;
  root.setProperty('--font-code', settings.codeFont ? `"${settings.codeFont.replace(/['"<>&;\\{}]/g, '')}", ${CODE_FONTS}` : CODE_FONTS);
  root.setProperty('--code-size', `${settings.codeFontSize}px`);
  for (const [kind, tokens] of Object.entries(HIGHLIGHT_TOKENS) as [HighlightKind, readonly string[]][]) {
    const style = settings.highlight[kind];
    for (const token of tokens) {
      if (style.color) root.setProperty(`--syntax-${token}`, style.color);
      else root.removeProperty(`--syntax-${token}`);
      root.setProperty(`--syntax-${token}-weight`, style.bold ? '700' : '400');
      root.setProperty(`--syntax-${token}-style`, style.italic ? 'italic' : 'normal');
      root.setProperty(`--syntax-${token}-decoration`, style.underline ? 'underline' : 'none');
    }
  }
  stage.style.backgroundColor = settings.borderKind !== 'image' && settings.borderColor ? settings.borderColor : '';
  stage.style.backgroundImage =
    settings.borderKind === 'pattern' ? borderTileUrl(settings.borderPattern) : settings.borderKind === 'image' && borderImage ? `url("${borderImage}")` : '';
  stage.style.backgroundSize = settings.borderKind === 'image' ? 'cover' : '';
  stage.style.backgroundPosition = settings.borderKind === 'image' ? 'center' : '';
}

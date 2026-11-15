// SPDX-License-Identifier: Apache-2.0
/**
 * The interface icons (section 11): drawn for XLogo-Next on a 24 px grid
 * with 1.5 px strokes in the current text colour, so that every theme,
 * including Windows high contrast, colours them. `fill` marks shapes drawn
 * solid. Icons that show a direction in time (undo, redo) are mirrored in
 * right-to-left languages by the style sheet.
 */
const ICONS = {
  zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.5 10.5h6M10.5 7.5v6"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M7.5 10.5h6"/>',
  find: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  cut: '<circle cx="7" cy="17.5" r="2.75"/><circle cx="17" cy="17.5" r="2.75"/><path d="M8.6 15.3 16.5 3.5M15.4 15.3 7.5 3.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="12" rx="2"/><path d="M5.5 15.5H5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5h9A1.5 1.5 0 0 1 15.5 5v.5"/>',
  paste: '<path d="M8.5 5H6.5A1.5 1.5 0 0 0 5 6.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5h-2"/><rect x="8.5" y="3" width="7" height="4" rx="1"/>',
  play: '<path class="fill" d="M8 5.2v13.6a.6.6 0 0 0 .9.5l10.6-6.8a.6.6 0 0 0 0-1L8.9 4.7a.6.6 0 0 0-.9.5z"/>',
  stop: '<rect class="fill" x="6" y="6" width="12" height="12" rx="2"/>',
  editor: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14 8 3 3M13 20h7"/>',
  camera:
    '<path d="M4 7.5h3l1.5-2h7l1.5 2h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  capture: '<path d="M4 8.5V5a1 1 0 0 1 1-1h3.5M15.5 4H19a1 1 0 0 1 1 1v3.5M20 15.5V19a1 1 0 0 1-1 1h-3.5M8.5 20H5a1 1 0 0 1-1-1v-3.5"/><circle cx="12" cy="12" r="3"/>',
  print: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14.5h10v6H7z"/>',
  undo: '<path class="flip" d="m9 5.5-5 5 5 5M4 10.5h10a5.5 5.5 0 0 1 0 11h-3"/>',
  redo: '<path class="flip" d="m15 5.5 5 5-5 5M20 10.5H10a5.5 5.5 0 0 0 0 11h3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  // The 3D viewer's light and fog buttons (5.4), and its reset view.
  light: '<path d="M9 17.5h6M10 20.5h4M12 3.5a5.5 5.5 0 0 0-3.4 9.8c.6.5.9 1.2.9 1.9v.3h5v-.3c0-.7.3-1.4.9-1.9A5.5 5.5 0 0 0 12 3.5z"/>',
  fog: '<path d="M3.5 8c2-1.6 3.7-1.6 5.7 0s3.7 1.6 5.7 0 3.7-1.6 5.6 0M3.5 12.5c2-1.6 3.7-1.6 5.7 0s3.7 1.6 5.7 0 3.7-1.6 5.6 0M3.5 17c2-1.6 3.7-1.6 5.7 0s3.7 1.6 5.7 0 3.7-1.6 5.6 0"/>',
  // The network indicator (7.1) and the chat window (6.19).
  network: '<circle cx="12" cy="18" r="1.5" class="fill"/><path d="M8.5 14.5a5 5 0 0 1 7 0M5.5 11.5a9.2 9.2 0 0 1 13 0M2.5 8.5a13.4 13.4 0 0 1 19 0"/>',
  chat: '<path d="M4 5.5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5V16.5H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/>',
  resetView: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
} as const;

export type IconName = keyof typeof ICONS;

export function iconSvg(name: IconName, size = 20): string {
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

/** Fills every `<span data-icon="name">` in the page. */
export function placeIcons(root: ParentNode): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    const name = element.dataset.icon as IconName;
    if (name in ICONS && !element.firstElementChild) element.innerHTML = iconSvg(name, Number(element.dataset.size ?? 20));
  }
}

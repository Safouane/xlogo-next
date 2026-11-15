// SPDX-License-Identifier: Apache-2.0
import type { Note } from '@xlogo-next/sound/sequence';

export type { Note } from '@xlogo-next/sound/sequence';

export type Rgb = readonly [number, number, number];
export type PenMode = 'paint' | 'erase' | 'reverse';
export type AreaMode = 'window' | 'fence' | 'wrap' | 'perspective';
export type Point3 = readonly [number, number, number];

/** A shape recorded for the 3D viewer (5.3): x, y, z, r, g, b for each vertex. */
export interface SceneShape {
  readonly kind: 'polygon' | 'line' | 'points';
  readonly vertices: readonly number[];
}

/** Everything recorded for the 3D viewer, for `polyview`. */
export interface Scene {
  readonly shapes: readonly SceneShape[];
  readonly labels: readonly { readonly text: string; readonly position: Point3; readonly color: Rgb; readonly size: number }[];
}

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

/**
 * The 2D drawing of sections 4 and 6.1 to 6.5 and 6.13, implemented by
 * `Drawing` in the graphics package. Inputs arrive checked and converted by
 * the commands. A method may throw an object with a `logoKey` property and a
 * `detail`, which the engine reports as that Logo error.
 */
export interface GraphicsHost {
  forward(distance: number): void;
  right(degrees: number): void;
  home(): void;
  setPosition(x: number, y: number): void;
  setHeading(heading: number): void;
  position(): readonly [number, number];
  heading(): number;
  towards(x: number, y: number): number;
  distance(x: number, y: number): number;
  circle(radius: number): void;
  arc(radius: number, from: number, to: number): void;
  dot(x: number, y: number): void;
  label(text: string): void;
  labelLength(text: string): number;

  setPenDown(down: boolean): void;
  isPenDown(): boolean;
  setPenMode(mode: PenMode): void;
  setPenColor(rgb: Rgb): void;
  penColor(): Rgb;
  setScreenColor(rgb: Rgb): void;
  screenColor(): Rgb;
  findColor(x: number, y: number): Rgb;
  setPenWidth(width: number): void;
  penWidth(): number;
  setPenShape(shape: number): void;
  penShape(): number;
  setQuality(quality: number): void;
  getQuality(): number;
  setShape(shape: number): void;
  shape(): number;
  setTurtleVisible(visible: boolean): void;
  isTurtleVisible(): boolean;
  clearScreen(): void;
  wash(): void;
  resetAll(): void;
  fill(): void;
  fillZone(): void;
  beginPolygon(): void;
  endPolygon(): void;

  setAreaMode(mode: AreaMode): void;
  setScreenSize(width: number, height: number): void;
  screenSize(): readonly [number, number];
  zoneSize(): readonly [number, number, number, number];
  setZoom(zoom: number): void;
  zoom(): number;
  setGrid(cellWidth: number, cellHeight: number): void;
  stopGrid(): void;
  setGridColor(rgb: Rgb): void;
  gridColor(): Rgb;
  isGridShown(): boolean;
  setAxis(step: number, which: 'both' | 'x' | 'y'): void;
  stopAxis(): void;
  setAxisColor(rgb: Rgb): void;
  axisColor(): Rgb;
  isXAxisShown(): boolean;
  isYAxisShown(): boolean;
  setAnimation(on: boolean): void;
  isAnimation(): boolean;
  repaint(): void;

  setFontSize(size: number): void;
  fontSize(): number;
  setFontName(index: number): void;
  fontName(): readonly [number, string];
  setFontJustify(horizontal: number, vertical: number): void;
  fontJustify(): readonly [number, number];

  setTurtle(id: number): void;
  activeTurtle(): number;
  turtleNumbers(): number[];
  eraseTurtle(id: number): void;
  setTurtlesMax(maximum: number): void;
  turtlesMax(): number;

  drawImage(image: RgbaImage): void;
  capture(area?: readonly [number, number, number, number]): RgbaImage;

  // 3D (sections 5 and 6.7): the commands check for perspective mode first.
  isPerspective(): boolean;
  position3(): Point3;
  setPosition3(x: number, y: number, z: number): void;
  towards3(x: number, y: number, z: number): number;
  distance3(x: number, y: number, z: number): number;
  dot3(x: number, y: number, z: number): void;
  rollRight(degrees: number): void;
  pitchUp(degrees: number): void;
  /** `[roll pitch heading]` (5.1). */
  orientation(): Point3;
  setOrientation(orientation: Point3): void;
  startShape(kind: SceneShape['kind']): void;
  endShape(kind: SceneShape['kind']): void;
  setTextRecording(on: boolean): void;
  scene(): Scene;
}

export type PathKind = 'file' | 'directory' | 'missing';

export interface DirectoryEntry {
  readonly name: string;
  readonly directory: boolean;
}

/**
 * Synchronous file access for the language's file commands. Implementations
 * throw `LogoError` with `error.fileNotFound` or `error.fileAccess`. Paths
 * reaching these methods are absolute; the engine resolves relative ones.
 */
export interface FileHost {
  homeDirectory(): string;
  isAbsolute(path: string): boolean;
  /** Joins a relative path onto an absolute directory, resolving `.` and `..`. */
  resolve(directory: string, relative: string): string;
  stat(path: string): PathKind;
  readText(path: string): string;
  /** Replaces the file's contents, as UTF-8. */
  writeText(path: string, text: string): void;
  appendText(path: string, text: string): void;
  list(directory: string): readonly DirectoryEntry[];
  /** Decodes a PNG or JPEG file. */
  readImage(path: string): RgbaImage;
  /** Encodes and writes an image as PNG or JPEG. */
  writeImage(path: string, image: RgbaImage, format: 'png' | 'jpeg'): void;
}

/** An on-screen control as the interface shows it (6.17). */
export interface ControlView {
  /** The identifier, in lower case. */
  readonly id: string;
  readonly kind: 'button' | 'menu';
  /** A button's caption. */
  readonly caption: string;
  /** A menu's items. */
  readonly items: readonly string[];
  /** The upper-left corner in drawing coordinates; the drawing's upper-left corner when absent. */
  readonly position?: readonly [number, number];
}

/** The text styles of section 6.6, by their English names. */
export const TEXT_STYLES = ['none', 'bold', 'italic', 'strike', 'underline', 'superscript', 'subscript'] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

/**
 * The interface around the drawing: the history's text appearance (6.6),
 * dialogs, the keyboard and the mouse (6.16), and the window's split (6.3).
 * Dialogs and waits block until the user answers, or throw `error.stopped`.
 */
export interface InterfaceHost {
  clearText(): void;
  setTextSize(size: number): void;
  textSize(): number;
  setTextColor(rgb: Rgb): void;
  textColor(): Rgb;
  /** Font number n of the same sorted system list as `setfontname`. */
  setTextFont(index: number): void;
  textFont(): readonly [number, string];
  /** An empty list means no style. */
  setTextStyles(styles: readonly TextStyle[]): void;
  textStyles(): readonly TextStyle[];

  /** Shows the text in a dialog and waits for OK. */
  message(text: string): void;
  /** Shows a dialog with a title and a text field, and returns what the user typed. */
  read(title: string): string;

  /** Whether a key has been pressed since the program began and not yet read. */
  keyPressed(): boolean;
  /** The pending key's code, or waits for the next key (6.16). */
  readKey(): number;
  /** Waits for the next mouse event: 0 moved, 1 left button, 2 next button, and so on. */
  readMouse(): number;
  /** The pointer's position in drawing coordinates. */
  mousePosition(): readonly [number, number];
  /** Whether the mouse has been used since the program began. */
  mouseUsed(): boolean;

  /** `bye`: quits the application, without the usual confirmation. */
  quit(): void;
  /** Opens the procedure editor on these procedures, or on all of them (7.2). The program goes on. */
  edit(names: readonly string[] | undefined): void;

  /** Shows these on-screen controls on the drawing, and only these (6.17). */
  showControls(controls: readonly ControlView[]): void;

  /** The drawing's share of the window, 0 to 1. */
  setSeparation(share: number): void;
  separation(): number;
}

/**
 * Sound (6.15). The engine keeps the sequence and the instrument; the host
 * plays notes and MP3 files.
 */
export interface SoundHost {
  /** The instrument a session starts with, from Preferences > Sound. */
  defaultInstrument(): number;
  /** Plays the notes and blocks until the last one ends, or throws `error.stopped` (decision S2). */
  play(notes: readonly Note[]): void;
  /** Starts an MP3, from a resolved path or a URL, and returns at once. */
  playMp3(source: string): void;
  stopMp3(): void;
}

/** One exchange a listening computer received (9.3). */
export type Received =
  | { readonly kind: 'execute'; readonly from: string; readonly procedures: string; readonly instructions: string }
  | { readonly kind: 'chat'; readonly from: string; readonly message: string }
  | { readonly kind: 'send'; readonly from: string; readonly data: string };

/**
 * The network (6.19, 9.3): the host speaks the protocol of old XLogo over TCP.
 * Each call blocks until it is done, or throws `error.network`,
 * `error.networkPort` or `error.stopped`.
 */
export interface NetHost {
  /** `sendtcp`: sends a line and returns the reply line. */
  send(computer: string, data: string): string;
  /** `executetcp`: sends the procedures, waits for OK, then sends the instructions. */
  execute(computer: string, procedures: string, instructions: string): void;
  /** `chattcp`: sends a message; the chat window shows it. */
  chat(computer: string, message: string): void;
  /** `listentcp`: waits for one exchange and returns it (C15, provisional). */
  listen(): Received;
}

/** Everything the engine needs from outside. */
export interface EngineHost extends GraphicsHost {
  /** Opens the 3D viewer with the recorded scene, or refreshes it (`polyview`, 5.4, decision D5). */
  showScene(scene: Scene): void;
  /** Shows a line in the history. */
  print(text: string): void;
  /** Shows text in the history without ending the line. */
  write(text: string): void;
  /** Blocks for the given number of milliseconds, or until STOP. */
  sleep(milliseconds: number): void;
  /** A random number from 0 up to, but not including, 1. */
  random(): number;
  /** Wall-clock time, in milliseconds since 1970, for `date` and `time`. */
  now(): number;
  /** Milliseconds since the application started, for `pasttime`. */
  uptime(): number;
  readonly files?: FileHost;
  /** Absent where there is no sound, as in most tests; the commands then report `error.notAvailable`. */
  readonly sound?: SoundHost;
  /** Absent where there is no network, as in most tests. */
  readonly net?: NetHost;
  /** Absent where there is no interface, as in tests; the commands then report `error.notAvailable`. */
  readonly ui?: InterfaceHost;
}

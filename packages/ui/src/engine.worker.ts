// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
import {
  controlAction,
  type ControlView,
  coreCommands,
  type EngineHost,
  type InterfaceHost,
  lgoText,
  listSource,
  loadLgo,
  LogoError,
  type NetHost,
  type Note,
  type Received,
  type Rgb,
  type Scene,
  type SoundHost,
  type TextStyle,
  Vm,
} from '@xlogo-next/core';
import {
  DisplayTable,
  Drawing,
  type DrawingDefaults,
  type DrawingSurface,
  type PixelRect,
  type Raster,
  SharedSurface,
  type Viewport,
} from '@xlogo-next/graphics';
import { type LanguageCode, loadLanguage } from '@xlogo-next/locales';
import { CanvasTextRenderer } from './canvas-text';
import type { EngineRequest, WorkerRequest, WorkerResponse } from './engine-protocol';
import { INITIAL_BRIDGE_BYTES, WorkerFileHost } from './file-bridge';
import { DEFAULT_TEXT_SIZE, type HistoryLine, type HistoryStyle, type Segment } from './history-text';
import { InputState } from './input-state';

const LOGICAL_SIZE = 1000;
/** Operations between STOP checks. Roughly 20 microseconds of work. */
const SLICE_OPERATIONS = 2048;
/** How long the worker may run before it lets queued messages through. */
const YIELD_AFTER_MS = 8;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: WorkerResponse): void => scope.postMessage(message);
const startedAt = performance.now();

let host: WorkerHost | undefined;
let vm: Vm | undefined;
let printBuffer: HistoryLine[] = [];
/** Text from `write` that no line break has ended yet. */
let partialLine: Segment[] = [];

function flushPrinted(endRun = false): void {
  if (endRun && partialLine.length > 0) {
    printBuffer.push({ segments: partialLine });
    partialLine = [];
  }
  if (printBuffer.length > 0) {
    post({ type: 'print', lines: printBuffer });
    printBuffer = [];
  }
}

/** History fonts the interface uses when a program has not chosen one. */
const HISTORY_FONTS = ['Cascadia Mono', 'Consolas', 'Courier New'];

/**
 * The interface around the drawing, from the engine's side: the appearance
 * of printed text (6.6), dialogs and input (6.16), and the window's split.
 */
class WorkerInterface implements InterfaceHost {
  private size = DEFAULT_TEXT_SIZE;
  private color: Rgb | undefined;
  private fontIndex: number | undefined;
  private fonts: readonly string[] | undefined;
  private styles: readonly TextStyle[] = [];
  /** The style of new text; one object per appearance, so equal segments merge. */
  private current: HistoryStyle | undefined;
  share: number;

  constructor(
    private readonly files: WorkerFileHost,
    readonly input: InputState,
    private readonly stopRequested: () => boolean,
    separation: number,
  ) {
    this.share = separation;
  }

  get style(): HistoryStyle | undefined {
    return this.current;
  }

  private restyle(): void {
    const font = this.fontIndex === undefined ? undefined : this.fontList()[this.fontIndex];
    const style: { -readonly [K in keyof HistoryStyle]: HistoryStyle[K] } = {};
    if (this.size !== DEFAULT_TEXT_SIZE) style.size = this.size;
    if (this.color) style.color = this.color;
    if (font) style.font = font;
    if (this.styles.length > 0) style.styles = this.styles;
    this.current = Object.keys(style).length > 0 ? style : undefined;
  }

  private fontList(): readonly string[] {
    return (this.fonts ??= this.files.fontFamilies());
  }

  clearText(): void {
    flushPrinted(true);
    post({ type: 'cleartext' });
  }

  setTextSize(size: number): void {
    this.size = size;
    this.restyle();
  }

  textSize(): number {
    return this.size;
  }

  setTextColor(rgb: Rgb): void {
    this.color = rgb;
    this.restyle();
  }

  /** Black until a program sets a colour, as printed on white in old XLogo; the theme shows it readably. */
  textColor(): Rgb {
    return this.color ?? [0, 0, 0];
  }

  setTextFont(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.fontList().length) throw new LogoError('error.wrongType', String(index));
    this.fontIndex = index;
    this.restyle();
  }

  textFont(): readonly [number, string] {
    const fonts = this.fontList();
    if (this.fontIndex !== undefined) return [this.fontIndex, fonts[this.fontIndex]!];
    const index = Math.max(0, fonts.findIndex((font) => HISTORY_FONTS.includes(font)));
    return [index, fonts[index] ?? HISTORY_FONTS[0]!];
  }

  setTextStyles(styles: readonly TextStyle[]): void {
    this.styles = styles;
    this.restyle();
  }

  textStyles(): readonly TextStyle[] {
    return this.styles;
  }

  message(text: string): void {
    flushPrinted();
    this.files.message(text);
  }

  read(title: string): string {
    flushPrinted();
    return this.files.read(title);
  }

  keyPressed(): boolean {
    return this.input.keyPressed();
  }

  readKey(): number {
    flushPrinted();
    return this.input.readKey(this.stopRequested);
  }

  readMouse(): number {
    flushPrinted();
    return this.input.readMouse(this.stopRequested);
  }

  mousePosition(): readonly [number, number] {
    return this.input.mousePosition();
  }

  mouseUsed(): boolean {
    return this.input.mouseUsed();
  }

  quit(): void {
    flushPrinted();
    post({ type: 'quit' });
  }

  edit(names: readonly string[] | undefined): void {
    flushPrinted();
    post({ type: 'edit', ...(names ? { names } : {}) });
  }

  setSeparation(share: number): void {
    this.share = share;
    post({ type: 'separation', share });
  }

  showControls(controls: readonly ControlView[]): void {
    post({ type: 'controls', controls });
  }

  separation(): number {
    return this.share;
  }
}

/** Adds text in the current style to the unfinished line, merging it with text of the same style. */
function appendSegment(text: string, style: HistoryStyle | undefined): void {
  if (text === '') return;
  const last = partialLine[partialLine.length - 1];
  if (last && last.style === style) partialLine[partialLine.length - 1] = { text: last.text + text, ...(style ? { style } : {}) };
  else partialLine.push({ text, ...(style ? { style } : {}) });
}

/**
 * The drawing's pixels and display state, in buffers shared with the
 * interface. A new screen size or a larger turtle table replaces a buffer and
 * hands the new one to the interface.
 */
class SharedDrawingSurface implements DrawingSurface, Viewport {
  shared: SharedSurface;
  display: DisplayTable;
  /** The drawing, once it has presented, so the display table can be brought up to date before a zoom. */
  private drawing: Drawing | undefined;

  constructor(shared: SharedSurface, turtlesMax: number) {
    this.shared = shared;
    this.display = DisplayTable.allocate(turtlesMax);
  }

  get raster(): Raster {
    return this.shared;
  }

  resize(width: number, height: number): Raster {
    this.shared = SharedSurface.allocate(width, height, this.shared.stopBuffer);
    post({ type: 'surface', buffer: this.shared.buffer, width, height });
    return this.shared;
  }

  present(dirty: PixelRect | undefined, drawing: Drawing): void {
    this.drawing = drawing;
    this.shared.writeTurtle(drawing.activeTurtleView());
    if (!this.display.write(drawing)) {
      this.display = DisplayTable.allocate(Math.max(drawing.turtlesMax(), drawing.turtleCount()), this.display);
      this.display.write(drawing);
      post({ type: 'display', buffer: this.display.buffer });
    }
    if (dirty) this.shared.publish({ x0: dirty.x0, y0: dirty.y0, x1: dirty.x1 + 1, y1: dirty.y1 + 1 });
  }

  zoom(): number {
    return this.display.zoom();
  }

  setZoom(zoom: number): void {
    // The interface needs the current size to place the drawing for the new zoom.
    if (this.drawing) this.display.write(this.drawing);
    this.display.requestZoom(zoom);
  }

  zone(): readonly [number, number, number, number] {
    return this.display.zone();
  }
}

/** Sound (6.15), played by the interface; `play` blocks until the music ends or STOP. */
class WorkerSound implements SoundHost {
  constructor(private readonly files: WorkerFileHost) {}
  defaultInstrument(): number {
    return this.files.defaultInstrument();
  }
  play(notes: readonly Note[]): void {
    flushPrinted();
    this.files.playNotes(notes);
  }
  playMp3(source: string): void {
    this.files.playMp3(source);
  }
  stopMp3(): void {
    this.files.stopMp3();
  }
}

/** The network (6.19, 9.3), spoken by the main process. */
class WorkerNet implements NetHost {
  constructor(private readonly files: WorkerFileHost) {}
  send(computer: string, data: string): string {
    return String(this.files.net({ op: 'send', computer, data }));
  }
  execute(computer: string, procedures: string, instructions: string): void {
    this.files.net({ op: 'execute', computer, procedures, instructions });
  }
  chat(computer: string, message: string): void {
    this.files.net({ op: 'chat', computer, message });
  }
  listen(): Received {
    flushPrinted();
    return this.files.net({ op: 'listen' }) as Received;
  }
}

/** Everything the engine needs: the drawing, plus history, time, randomness, files, sound and network. */
class WorkerHost extends Drawing implements EngineHost {
  readonly sound: WorkerSound;
  readonly net: WorkerNet;

  constructor(
    readonly target: SharedDrawingSurface,
    pixelRatio: number,
    readonly files: WorkerFileHost,
    defaultFont: string,
    readonly ui: WorkerInterface,
    width: number,
    height: number,
  ) {
    super(target, {
      logicalWidth: width,
      logicalHeight: height,
      ratio: pixelRatio,
      text: new CanvasTextRenderer(),
      defaultFont,
      viewport: target,
      // Listing fonts takes time and memory, so it happens only when a program asks.
      loadFonts: () => {
        const families = files.fontFamilies();
        return { fonts: families, defaultFont: families.includes(defaultFont) ? defaultFont : (families[0] ?? defaultFont) };
      },
    });
    this.sound = new WorkerSound(files);
    this.net = new WorkerNet(files);
  }

  /** The drawing speed (4.8), 0 to 10: below 10, each turtle step waits a little. */
  speed = 10;

  /** The pause after a turtle step at the current speed, skipped in animation mode. */
  private step(): void {
    if (this.speed >= 10 || this.isAnimation()) return;
    const fraction = (10 - this.speed) / 10;
    this.sleep(Math.round(fraction * fraction * 250));
  }

  override forward(distance: number): void {
    super.forward(distance);
    this.step();
  }

  override right(degrees: number): void {
    super.right(degrees);
    this.step();
  }

  override setPosition(x: number, y: number): void {
    super.setPosition(x, y);
    this.step();
  }

  override setPosition3(x: number, y: number, z: number): void {
    super.setPosition3(x, y, z);
    this.step();
  }

  /** `polyview`: the interface opens the 3D viewer with the scene (5.4). */
  showScene(scene: Scene): void {
    flushPrinted();
    post({ type: 'scene', scene });
  }

  override setHeading(heading: number): void {
    super.setHeading(heading);
    this.step();
  }

  override home(): void {
    super.home();
    this.step();
  }

  override circle(radius: number): void {
    super.circle(radius);
    this.step();
  }

  override arc(radius: number, from: number, to: number): void {
    super.arc(radius, from, to);
    this.step();
  }

  print(text: string): void {
    this.write(`${text}\n`);
  }

  write(text: string): void {
    const parts = text.split('\n');
    const style = this.ui.style;
    parts.forEach((part, index) => {
      appendSegment(part, style);
      if (index < parts.length - 1) {
        printBuffer.push({ segments: partialLine });
        partialLine = [];
      }
    });
  }

  sleep(milliseconds: number): void {
    this.publishIfLive();
    flushPrinted();
    this.target.shared.sleep(milliseconds);
  }

  random(): number {
    return Math.random();
  }

  now(): number {
    return Date.now();
  }

  uptime(): number {
    return performance.now() - startedAt;
  }
}

async function initialise(
  pixelRatio: number,
  defaultFont: string,
  code: LanguageCode,
  input: InputState,
  separation: number,
  defaults: DrawingDefaults,
  speed: number,
): Promise<void> {
  // Only the active language's command table is loaded.
  const language = await loadLanguage(code);
  // The drawing starts at the preferences' size, so the buffer is allocated once.
  const width = Math.round(defaults.width * pixelRatio);
  const height = Math.round(defaults.height * pixelRatio);
  const shared = SharedSurface.allocate(width, height);
  const target = new SharedDrawingSurface(shared, 16);
  const fileBridge = new SharedArrayBuffer(INITIAL_BRIDGE_BYTES);
  const files = new WorkerFileHost(
    fileBridge,
    (message) => {
      flushPrinted();
      post(message);
    },
    () => target.shared.stopRequested,
  );
  const ui = new WorkerInterface(files, input, () => target.shared.stopRequested, separation);
  host = new WorkerHost(target, width / defaults.width, files, defaultFont, ui, defaults.width, defaults.height);
  host.setDefaults(defaults);
  host.speed = speed;
  vm = new Vm(host, coreCommands, language);
  host.resetAll();
  host.publishIfLive();
  post({
    type: 'ready',
    buffer: shared.buffer,
    width,
    height,
    stopBuffer: shared.stopBuffer,
    display: target.display.buffer,
    fileBridge,
  });
}

const procedureNames = (engine: Vm): string[] => [...engine.workspace.procedures.values()].map((entry) => entry.name);

/**
 * The editor's text (7.2): the procedures asked for, or all of them. A name
 * that is not a procedure yet gets an empty one to fill in.
 */
function editorText(id: number, names: readonly string[] | undefined): WorkerResponse {
  const engine = vm!;
  const { to, end } = engine.language.words;
  const all = [...engine.workspace.procedures.values()];
  const blocks = names
    ? names.map((name) => engine.workspace.procedures.get(name.toLowerCase())?.source(to, end).trimEnd() ?? `${to} ${name}\n${end}`)
    : all.map((procedure) => procedure.source(to, end).trimEnd());
  return { type: 'editorText', id, text: blocks.join('\n\n'), mainCommand: engine.mainCommand };
}

/** Answers a request from the interface; a Logo error becomes a failed reply. */
function answer(id: number, request: EngineRequest): WorkerResponse {
  const engine = vm!;
  const world = host!;
  const reply = (value?: unknown): WorkerResponse => ({ type: 'reply', id, ok: true, value, procedures: procedureNames(engine), mainCommand: engine.mainCommand });
  try {
    switch (request.op) {
      case 'lgoText':
        return reply(lgoText(engine, [...engine.workspace.procedures.values()]));
      case 'loadLgo':
        loadLgo(engine, request.text);
        return reply();
      case 'newWorkspace':
        engine.workspace.procedures.clear();
        engine.workspace.globals.clear();
        engine.workspace.propertyLists.clear();
        engine.workspace.generation++;
        engine.mainCommand = '';
        return reply();
      case 'colors':
        return reply({ pen: world.penColor(), screen: world.screenColor() });
      case 'setColor':
        if (request.which === 'pen') world.setPenColor(request.rgb);
        else world.setScreenColor(request.rgb);
        world.publishIfLive();
        return reply();
      case 'loadLibrary':
        return reply(request.texts.flatMap((text) => engine.defineLibrary(text)));
      case 'procedureList':
        return reply(procedureNames(engine));
      case 'eraseProcedures':
        for (const name of request.names) engine.workspace.eraseProcedure(name);
        return reply();
      case 'reorderProcedures':
        engine.workspace.reorderProcedures(request.names);
        return reply();
    }
  } catch (error) {
    const logoError = error instanceof LogoError ? error : new LogoError('error.internal' as never, error instanceof Error ? error.message : String(error));
    return { type: 'reply', id, ok: false, errorKey: logoError.key, detail: logoError.detail, procedures: procedureNames(engine), mainCommand: engine.mainCommand };
  }
}

function define(id: number, text: string, mainCommand: string): WorkerResponse {
  const engine = vm!;
  try {
    engine.defineFromSource(text);
    engine.mainCommand = mainCommand.trim();
    return { type: 'defined', id, ok: true, procedures: procedureNames(engine) };
  } catch (error) {
    const logoError = error instanceof LogoError ? error : new LogoError('error.syntax', error instanceof Error ? error.message : String(error));
    return { type: 'defined', id, ok: false, errorKey: logoError.key, detail: logoError.detail, procedures: procedureNames(engine) };
  }
}

/** Lets queued messages through. A MessageChannel avoids the setTimeout clamp. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

async function runProgram(id: number, source: string): Promise<void> {
  const engine = vm!;
  const world = host!;
  const started = performance.now();
  const finish = (outcome: 'done' | 'stopped' | 'error', errorKey?: string, detail?: string, procedure?: string): void => {
    const stoppedAt = outcome === 'stopped' ? performance.timeOrigin + performance.now() : undefined;
    world.endPolygon();
    world.setAnimation(false);
    world.publishIfLive();
    flushPrinted(true);
    post({
      type: 'finished',
      id,
      outcome,
      engineMs: performance.now() - started,
      statements: engine.statements,
      ...(stoppedAt === undefined ? {} : { stoppedAt }),
      ...(errorKey === undefined ? {} : { errorKey }),
      ...(detail === undefined ? {} : { detail }),
      ...(procedure === undefined ? {} : { procedure }),
      procedures: procedureNames(engine),
    });
  };

  world.ui.input.resetForRun();
  try {
    engine.load(source);
    let lastYield = performance.now();
    for (;;) {
      const state = engine.runSlice(SLICE_OPERATIONS);
      if (world.target.shared.stopRequested) {
        engine.reset();
        return finish('stopped', 'error.stopped');
      }
      if (state === 'done') return finish('done');
      // The camera icon beside the history leaves animation mode (section 4.8).
      if (world.target.display.takeLeaveAnimation()) world.setAnimation(false);
      world.publishIfLive();
      const now = performance.now();
      if (now - lastYield >= YIELD_AFTER_MS) {
        flushPrinted();
        await yieldToEventLoop();
        lastYield = performance.now();
      }
    }
  } catch (error) {
    if (error instanceof LogoError) {
      if (error.key === 'error.stopped') return finish('stopped', error.key);
      return finish('error', error.key, error.detail, error.procedure);
    }
    finish('error', 'error.internal', error instanceof Error ? error.message : String(error));
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const message = event.data;
  if (message.type === 'init') {
    void initialise(message.pixelRatio, message.defaultFont, message.language, new InputState(message.input), message.separation, message.defaults, message.speed);
  } else if (message.type === 'preferences') {
    host?.setDefaults(message.defaults);
    if (host) host.speed = message.speed;
  }
  else if (message.type === 'separation') {
    if (host) host.ui.share = message.share;
  } else if (message.type === 'editorText') post(editorText(message.id, message.names));
  else if (message.type === 'define') post(define(message.id, message.text, message.mainCommand));
  else if (message.type === 'request') post(answer(message.id, message.request));
  else if (message.type === 'editorClosed') {
    if (message.clearVariables) vm?.workspace.globals.clear();
    if (message.clearScreen && host) {
      host.clearScreen();
      host.publishIfLive();
    }
  }
  else if (message.type === 'language') void loadLanguage(message.language).then((language) => vm?.setLanguage(language));
  else if (message.control && vm) {
    // A click on a control runs its action; a control or action that has gone runs nothing.
    const action = controlAction(vm, message.control.id, message.control.index);
    void runProgram(message.id, action ? listSource(action) : '');
  } else void runProgram(message.id, message.source);
};

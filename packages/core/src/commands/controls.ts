// SPDX-License-Identifier: Apache-2.0
import { type Command, command } from '../command';
import type { ControlView, InterfaceHost } from '../host';
import { formatForPrint, LogoList, type Value, wrongType } from '../values';
import type { Vm } from '../vm';
import { listInput, notAvailable, numberInput, wordInput } from './args';

/**
 * The on-screen controls, prefix `ui` (section 6.17): buttons and drop-down
 * lists placed on the drawing. The engine keeps each control and its
 * actions; the interface shows the drawn ones and asks the engine to run an
 * action when one is clicked (decision G1). `guiremove` and `resetall` remove
 * controls; `clearscreen` leaves them, since they are not part of the drawing
 * (decision G2). Making a control with an identifier already in use replaces
 * the old control.
 */

interface Control {
  readonly kind: 'button' | 'menu';
  readonly caption: string;
  readonly items: readonly string[];
  position: readonly [number, number] | undefined;
  /** A button's instruction list, or a menu's lists, one per item. */
  actions: readonly LogoList[];
  drawn: boolean;
}

type ControlState = Map<string, Control>;

function ui(vm: Vm, name: string): InterfaceHost {
  return vm.host.ui ?? notAvailable(name);
}

function controls(vm: Vm): ControlState {
  vm.controlState ??= new Map<string, Control>();
  return vm.controlState as ControlState;
}

/** Identifiers compare without case, as Logo names do. */
const key = (id: string): string => id.toLowerCase();

function found(vm: Vm, args: readonly Value[], name: string): Control {
  const control = controls(vm).get(key(wordInput(args, 0, name)));
  if (!control) throw wrongType(name, args[0]!);
  return control;
}

/** Tells the interface which controls to show, in the order they were made. */
function show(vm: Vm, name: string): void {
  const views: ControlView[] = [];
  for (const [id, control] of controls(vm)) {
    if (!control.drawn) continue;
    views.push({ id, kind: control.kind, caption: control.caption, items: control.items, ...(control.position ? { position: control.position } : {}) });
  }
  ui(vm, name).showControls(views);
}

function make(vm: Vm, id: string, control: Omit<Control, 'position' | 'actions' | 'drawn'>, name: string): void {
  const state = controls(vm);
  const wasDrawn = state.get(key(id))?.drawn ?? false;
  state.delete(key(id));
  state.set(key(id), { ...control, position: undefined, actions: [], drawn: false });
  if (wasDrawn) show(vm, name);
}

/** The instruction list a click runs: a button's, or a menu item's. Undefined if there is none. */
export function controlAction(vm: Vm, id: string, index: number): LogoList | undefined {
  const control = controls(vm).get(key(id));
  if (!control) return undefined;
  return control.kind === 'button' ? control.actions[0] : control.actions[index];
}

/** `resetall` removes every control (decision G2). */
export function removeAllControls(vm: Vm): void {
  if (!vm.controlState || controls(vm).size === 0) return;
  controls(vm).clear();
  vm.host.ui?.showControls([]);
}

export const controlCommands: readonly Command[] = [
  command('ui', 'guibutton', 2, (vm, a, n) => {
    ui(vm, n);
    make(vm, wordInput(a, 0, n), { kind: 'button', caption: formatForPrint(a[1]!), items: [] }, n);
  }),
  command('ui', 'guimenu', 2, (vm, a, n) => {
    ui(vm, n);
    const items = listInput(a, 1, n).items.map((item) => formatForPrint(item));
    if (items.length === 0) throw wrongType(n, a[1]!);
    make(vm, wordInput(a, 0, n), { kind: 'menu', caption: '', items }, n);
  }),
  command('ui', 'guiposition', 2, (vm, a, n) => {
    const control = found(vm, a, n);
    const point = listInput(a, 1, n);
    if (point.items.length !== 2) throw wrongType(n, point);
    const position = [numberInput(point.items as Value[], 0, n), numberInput(point.items as Value[], 1, n)] as const;
    control.position = position;
    if (control.drawn) show(vm, n);
  }),
  command('ui', 'guiaction', 2, (vm, a, n) => {
    const control = found(vm, a, n);
    const list = listInput(a, 1, n);
    if (control.kind === 'button') {
      control.actions = [list];
      return;
    }
    // A menu takes one instruction list per item.
    control.actions = list.items.map((item) => {
      if (!(item instanceof LogoList)) throw wrongType(n, list);
      return item;
    });
  }),
  command('ui', 'guidraw', 1, (vm, a, n) => {
    const control = found(vm, a, n);
    control.drawn = true;
    show(vm, n);
  }),
  command('ui', 'guiremove', 1, (vm, a, n) => {
    const control = found(vm, a, n);
    controls(vm).delete(key(wordInput(a, 0, n)));
    if (control.drawn) show(vm, n);
  }),
];

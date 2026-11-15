// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { type ControlView, controlAction, type InterfaceHost, listSource, type Rgb, type TextStyle } from '../src/index';
import { STANDARD_DEFAULTS } from '../../graphics/src/index';
import { session } from './harness';

/** An interface that records what the commands ask of it. */
class FakeInterface implements InterfaceHost {
  cleared = 0;
  size = 12;
  color: Rgb = [0, 0, 0];
  font = 0;
  styles: readonly TextStyle[] = [];
  messages: string[] = [];
  readTitles: string[] = [];
  replies: string[] = [];
  keys: number[] = [];
  mouseEvents: number[] = [];
  position: readonly [number, number] = [0, 0];
  usedMouse = false;
  share = 0.6;
  edits: (readonly string[] | undefined)[] = [];
  quits = 0;

  clearText(): void {
    this.cleared++;
  }
  setTextSize(size: number): void {
    this.size = size;
  }
  textSize(): number {
    return this.size;
  }
  setTextColor(rgb: Rgb): void {
    this.color = rgb;
  }
  textColor(): Rgb {
    return this.color;
  }
  setTextFont(index: number): void {
    this.font = index;
  }
  textFont(): readonly [number, string] {
    return [this.font, 'Cascadia Mono'];
  }
  setTextStyles(styles: readonly TextStyle[]): void {
    this.styles = styles;
  }
  textStyles(): readonly TextStyle[] {
    return this.styles;
  }
  message(text: string): void {
    this.messages.push(text);
  }
  read(title: string): string {
    this.readTitles.push(title);
    return this.replies.shift() ?? '';
  }
  keyPressed(): boolean {
    return this.keys.length > 0;
  }
  readKey(): number {
    return this.keys.shift() ?? 0;
  }
  readMouse(): number {
    return this.mouseEvents.shift() ?? 0;
  }
  mousePosition(): readonly [number, number] {
    return this.position;
  }
  mouseUsed(): boolean {
    return this.usedMouse;
  }
  quit(): void {
    this.quits++;
  }
  edit(names: readonly string[] | undefined): void {
    this.edits.push(names);
  }
  shown: (readonly ControlView[])[] = [];
  showControls(controls: readonly ControlView[]): void {
    this.shown.push(controls);
  }
  setSeparation(share: number): void {
    this.share = share;
  }
  separation(): number {
    return this.share;
  }
}

const withInterface = (language: 'en' | 'fr' = 'en') => {
  const s = session(language);
  const fake = new FakeInterface();
  s.host.ui = fake;
  return { s, fake };
};

describe('history text commands (6.6)', () => {
  it('sets and reports size, colour and font', () => {
    const { s, fake } = withInterface();
    s.run('settextsize 18 settc [200 10 10] settn 3');
    expect([fake.size, fake.color, fake.font]).toEqual([18, [200, 10, 10], 3]);
    expect(s.value('ts')).toBe('18');
    expect(s.value('textcolor')).toBe('[ 200 10 10 ]');
    expect(s.value('textname')).toBe('[ 3 [ Cascadia Mono ] ]');
    expect(s.errorOf('settextsize 0')).toBe('error.wrongType');
  });

  it('reports one style as a word and several as a list, as old XLogo', () => {
    const { s, fake } = withInterface();
    s.run('setstyle "bold');
    expect(fake.styles).toEqual(['bold']);
    expect(s.value('style')).toBe('bold');
    s.run('setstyle [bold underline]');
    expect(s.value('style')).toBe('[ bold underline ]');
    s.run('setsty "superscript');
    expect(fake.styles).toEqual(['superscript']);
    s.run('setstyle "none');
    expect(s.value('style')).toBe('none');
    expect(s.errorOf('setstyle "shiny')).toBe('error.wrongType');
  });

  it('uses the style names of the active language', () => {
    const { s, fake } = withInterface('fr');
    s.run('fixestyle [gras souligne]');
    expect(fake.styles).toEqual(['bold', 'underline']);
    expect(s.value('style')).toBe('[ gras souligne ]');
  });

  it('clears the history and shows messages', () => {
    const { s, fake } = withInterface();
    s.run('ct message [Hello there]');
    expect(fake.cleared).toBe(1);
    expect(fake.messages).toEqual(['Hello there']);
  });
});

describe('keyboard, mouse and dialogs (6.16)', () => {
  it('reads keys and mouse events', () => {
    const { s, fake } = withInterface();
    expect(s.value('key?')).toBe('false');
    fake.keys.push(65);
    expect(s.value('key?')).toBe('true');
    expect(s.value('readchar')).toBe('65');
    fake.mouseEvents.push(1);
    fake.position = [12, -40];
    fake.usedMouse = true;
    expect(s.value('readmouse')).toBe('1');
    expect(s.value('mousepos')).toBe('[ 12 -40 ]');
    expect(s.value('mouse?')).toBe('true');
  });

  it('stores what read gets as a word, or a list for several words', () => {
    const { s, fake } = withInterface();
    fake.replies.push('Ada', 'blue green');
    s.run('read [Your name?] "name read [Colours?] "colours');
    expect(fake.readTitles).toEqual(['Your name?', 'Colours?']);
    expect(s.value(':name')).toBe('Ada');
    expect(s.value(':colours')).toBe('[ blue green ]');
  });

  it('sets and reports the separation, refusing values outside 0 to 1', () => {
    const { s, fake } = withInterface();
    s.run('setsep 0.3');
    expect(fake.share).toBe(0.3);
    expect(s.value('separation')).toBe('0.3');
    expect(s.errorOf('setseparation 1.5')).toBe('error.wrongType');
  });

  it('reports the commands as not available without an interface', () => {
    expect(session().errorOf('readchar')).toBe('error.notAvailable');
  });
});

describe('the procedure editor (7.2)', () => {
  it('opens on the procedures asked for, or on all of them', () => {
    const { s, fake } = withInterface();
    s.run('edit "square ed [square circle] editall');
    expect(fake.edits).toEqual([['square'], ['square', 'circle'], undefined]);
  });

  it('defines all the procedures of the editor text, or none of them', () => {
    const { s } = withInterface();
    expect(s.vm.defineFromSource(['to one', 'print 1', 'end', '', 'to two', 'print 2', 'end', 'stray text'].join('\n'))).toEqual(['one', 'two']);
    expect(() => s.vm.defineFromSource(['to three', 'print 3', 'end', 'to forward', 'end'].join('\n'))).toThrow();
    expect(s.vm.workspace.procedures.has('three')).toBe(false);
    s.run('two');
    expect(s.host.lines).toEqual(['2']);
  });
});

describe('startup files, the Procedure Eraser and bye (8.1)', () => {
  it('makes startup-file procedures read-only built-in commands', () => {
    const { s } = withInterface();
    expect(s.vm.defineLibrary(['﻿to star :n', 'print :n', 'end'].join('\n'))).toEqual(['star']);
    s.run('star 5');
    expect(s.host.lines).toEqual(['5']);
    expect(s.errorOf(['to star', 'end'].join('\n'))).toBe('error.isPrimitive');
    expect(() => s.vm.defineFromSource(['to star', 'end'].join('\n'))).toThrow();
    s.run('erp "star eraseall star 6');
    expect(s.host.lines).toEqual(['5', '6']);
    expect(s.value('procedures')).toBe('[ ]');
  });

  it('reorders procedures for the editor', () => {
    const { s } = withInterface();
    s.vm.defineFromSource(['to a', 'end', 'to b', 'end', 'to c', 'end'].join('\n'));
    s.vm.workspace.reorderProcedures(['c', 'A']);
    expect(s.value('procedures')).toBe('[ c a b ]');
  });

  it('quits with bye', () => {
    const { s, fake } = withInterface();
    s.run('bye');
    expect(fake.quits).toBe(1);
  });
});

describe('preference defaults for resetall (4.3, 8.2)', () => {
  it('restores the defaults the preferences set, and leaves the drawing alone until then', () => {
    const { s } = withInterface();
    s.host.setDefaults({ ...STANDARD_DEFAULTS, penColor: [255, 0, 0], screenColor: [0, 0, 64], turtlesMax: 4, grid: 25, axes: 50, quality: 1, penShape: 1 });
    expect(s.value('pencolor')).toBe('[ 0 0 0 ]');
    s.run('resetall');
    expect(s.value('pencolor')).toBe('[ 255 0 0 ]');
    expect(s.value('screencolor')).toBe('[ 0 0 64 ]');
    expect(s.value('turtlesmax')).toBe('4');
    expect(s.value('grid?')).toBe('true');
    expect(s.value('drawingquality')).toBe('1');
    expect(s.value('penshape')).toBe('1');
  });

  it('lifts the pen width limit with -1', () => {
    const { s } = withInterface();
    s.host.setDefaults({ ...STANDARD_DEFAULTS, maxPenWidth: -1 });
    s.run('setpenwidth 500');
    expect(s.value('penwidth')).toBe('500');
  });
});

describe('on-screen controls (6.17)', () => {
  it('makes, places, draws and removes buttons and menus', () => {
    const { s, fake } = withInterface();
    s.run('guibutton "go [Go on] guimenu "speed [slow fast] guiposition "go [-100 50]');
    // Nothing shows until guidraw.
    expect(fake.shown).toEqual([]);
    s.run('guidraw "go guidraw "Speed');
    expect(fake.shown.at(-1)).toEqual([
      { id: 'go', kind: 'button', caption: 'Go on', items: [], position: [-100, 50] },
      { id: 'speed', kind: 'menu', caption: '', items: ['slow', 'fast'] },
    ]);
    s.run('guiposition "speed [0 0]');
    expect(fake.shown.at(-1)![1]).toMatchObject({ id: 'speed', position: [0, 0] });
    s.run('guiremove "go');
    expect(fake.shown.at(-1)!.map((control) => control.id)).toEqual(['speed']);
  });

  it('keeps the actions for the interface to run, one list per menu item', () => {
    const { s } = withInterface();
    s.run('guibutton "b "Draw guiaction "b [fd 100 rt 90] guimenu "m [a b] guiaction "m [[print "a] [print "b]]');
    expect(listSource(controlAction(s.vm, 'B', 0)!)).toBe('fd 100 rt 90');
    expect(listSource(controlAction(s.vm, 'm', 1)!)).toBe('print "b');
    expect(controlAction(s.vm, 'm', 5)).toBeUndefined();
    expect(controlAction(s.vm, 'none', 0)).toBeUndefined();
  });

  it('resetall removes controls; clearscreen leaves them (decision G2)', () => {
    const { s, fake } = withInterface();
    s.run('guibutton "b "Draw guidraw "b clearscreen');
    expect(fake.shown.at(-1)).toHaveLength(1);
    s.run('resetall');
    expect(fake.shown.at(-1)).toEqual([]);
    expect(s.errorOf('guidraw "b')).toBe('error.wrongType');
  });

  it('a new control with the same identifier replaces the old one', () => {
    const { s, fake } = withInterface();
    s.run('guibutton "b "One guidraw "b guibutton "b "Two');
    expect(fake.shown.at(-1)).toEqual([]);
    s.run('guidraw "b');
    expect(fake.shown.at(-1)![0]!.caption).toBe('Two');
  });

  it('rejects unknown controls, empty menus, bad positions and menu actions that are not lists', () => {
    const { s } = withInterface();
    expect(s.errorOf('guidraw "nothing')).toBe('error.wrongType');
    expect(s.errorOf('guimenu "m []')).toBe('error.wrongType');
    s.run('guimenu "m [a b]');
    expect(s.errorOf('guiposition "m [1]')).toBe('error.wrongType');
    expect(s.errorOf('guiaction "m [print 1]')).toBe('error.wrongType');
    expect(session().errorOf('guibutton "b "B')).toBe('error.notAvailable');
  });
});

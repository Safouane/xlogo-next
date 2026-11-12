// SPDX-License-Identifier: Apache-2.0
import { type Command, command, reporter } from '../command';
import { type InterfaceHost, TEXT_STYLES, type TextStyle } from '../host';
import { readListContents } from '../reader';
import { formatForPrint, LogoList, toNumber, type Value, wordText, wrongType } from '../values';
import type { Vm } from '../vm';
import { integerInput, notAvailable, numberInput, wordInput } from './args';
import { colorInput } from './graphics';

/**
 * The interface commands, prefix `ui`: history text (section 6.6), dialogs,
 * keyboard and mouse (6.16), and the window's split (`setseparation`, 6.3,
 * which the captured tables file under `drawing`).
 */

function ui(vm: Vm, name: string): InterfaceHost {
  return vm.host.ui ?? notAvailable(name);
}

/**
 * The language-words file names the styles by keys that are mostly their
 * English names; superscript's key is `exposant`.
 */
const STYLE_KEYS: Readonly<Record<TextStyle, string>> = {
  none: 'none',
  bold: 'bold',
  italic: 'italic',
  strike: 'strike',
  underline: 'underline',
  superscript: 'exposant',
  subscript: 'subscript',
};

/** A style's name in the active language. */
const styleName = (vm: Vm, style: TextStyle): string => vm.language.words.styles[STYLE_KEYS[style]] ?? style;

function styleNamed(vm: Vm, word: string, commandName: string, value: Value): TextStyle {
  const wanted = word.toLowerCase();
  const style = TEXT_STYLES.find((candidate) => styleName(vm, candidate).toLowerCase() === wanted);
  if (!style) throw wrongType(commandName, value);
  return style;
}

/** `setstyle "bold` or `setstyle [bold underline]`; `none` clears every style. */
function stylesInput(vm: Vm, args: readonly Value[], name: string): TextStyle[] {
  const value = args[0]!;
  const words = value instanceof LogoList ? value.items.map((item) => wordText(item, name)) : [wordText(value, name)];
  const styles = words.map((word) => styleNamed(vm, word, name, value));
  return styles.includes('none') ? [] : [...new Set(styles)];
}

/** `style` reports one style as a word and several as a list, as old XLogo does. */
function stylesValue(vm: Vm, styles: readonly TextStyle[]): Value {
  if (styles.length === 0) return styleName(vm, 'none');
  if (styles.length === 1) return styleName(vm, styles[0]!);
  return new LogoList(styles.map((style) => styleName(vm, style)));
}

/** The reply of `read`: a word, or a list when the user typed several words. */
function replyValue(text: string): Value {
  const trimmed = text.trim();
  if (trimmed === '') return new LogoList([]);
  if (!/\s/.test(trimmed)) return trimmed;
  return readListContents(trimmed);
}

export const interfaceCommands: readonly Command[] = [
  // History text (6.6)
  command('ui', 'cleartext', 0, (vm, _a, n) => ui(vm, n).clearText()),
  command('ui', 'settextsize', 1, (vm, a, n) => {
    const size = numberInput(a, 0, n);
    if (!(size > 0)) throw wrongType(n, a[0]!);
    ui(vm, n).setTextSize(size);
  }),
  reporter('ui', 'textsize', 0, (vm, _a, n) => ui(vm, n).textSize()),
  command('ui', 'settextcolor', 1, (vm, a, n) => ui(vm, n).setTextColor(colorInput(a, 0, n))),
  reporter('ui', 'textcolor', 0, (vm, _a, n) => new LogoList([...ui(vm, n).textColor()])),
  command('ui', 'settextname', 1, (vm, a, n) => ui(vm, n).setTextFont(integerInput(a, 0, n))),
  reporter('ui', 'textname', 0, (vm, _a, n) => {
    const [index, name] = ui(vm, n).textFont();
    return new LogoList([index, new LogoList(name.split(' '))]);
  }),
  command('ui', 'setstyle', 1, (vm, a, n) => ui(vm, n).setTextStyles(stylesInput(vm, a, n))),
  reporter('ui', 'style', 0, (vm, _a, n) => stylesValue(vm, ui(vm, n).textStyles())),
  command('ui', 'message', 1, (vm, a, n) => ui(vm, n).message(formatForPrint(a[0]!))),

  // Keyboard and mouse (6.16)
  reporter('ui', 'key?', 0, (vm, _a, n) => vm.bool(ui(vm, n).keyPressed())),
  reporter('ui', 'readcharacter', 0, (vm, _a, n) => ui(vm, n).readKey()),
  command('ui', 'read', 2, (vm, a, n) => {
    const title = formatForPrint(a[0]!);
    const variable = wordInput(a, 1, n);
    vm.make(variable, replyValue(ui(vm, n).read(title)));
  }),
  reporter('ui', 'readmouse', 0, (vm, _a, n) => ui(vm, n).readMouse()),
  reporter('ui', 'mouseposition', 0, (vm, _a, n) => new LogoList([...ui(vm, n).mousePosition()])),
  reporter('ui', 'mouse?', 0, (vm, _a, n) => vm.bool(ui(vm, n).mouseUsed())),

  // The window's split (6.3)
  command('drawing', 'setseparation', 1, (vm, a, n) => {
    const share = toNumber(a[0]!, n);
    if (!(share >= 0 && share <= 1)) throw wrongType(n, a[0]!);
    ui(vm, n).setSeparation(share);
  }),
  reporter('drawing', 'separation', 0, (vm, _a, n) => ui(vm, n).separation()),
];

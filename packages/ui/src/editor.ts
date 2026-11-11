// SPDX-License-Identifier: Apache-2.0
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { defaultHighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
/** Logo highlighting with the given command names, in lower case. */
const logoLanguage = (commandNames: ReadonlySet<string>) => StreamLanguage.define<null>({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('#')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"[^\s[\]()+\-*/=<>&|#]*/)) return 'string';
    if (stream.match(/^:[^\s[\]()+\-*/=<>&|#]*/)) return 'variableName';
    if (stream.match(/^\d+(\.\d*)?/)) return 'number';
    if (stream.match(/^[[\]()]/)) return 'bracket';
    if (stream.match(/^[+\-*/=<>&|]/)) return 'operator';
    const word = stream.match(/^[^\s[\]()+\-*/=<>&|#]+/) as RegExpMatchArray | null;
    if (word && commandNames.has(word[0].toLowerCase())) return 'keyword';
    return null;
  },
});

export function createEditor(parent: HTMLElement, initialText: string, commandNames: ReadonlySet<string>): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: initialText,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        logoLanguage(commandNames),
        syntaxHighlighting(defaultHighlightStyle),
        keymap.of([...defaultKeymap, ...historyKeymap]),
      ],
    }),
  });
}

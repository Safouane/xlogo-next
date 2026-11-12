// SPDX-License-Identifier: Apache-2.0
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { firstToken, type TokenKind } from './logo-tokens';

/** CodeMirror style names for each kind of Logo token. */
const STYLES: Partial<Record<TokenKind, string>> = {
  comment: 'comment',
  word: 'string',
  variable: 'variableName',
  number: 'number',
  bracket: 'bracket',
  operator: 'operator',
  command: 'keyword',
  procedure: 'procedure',
};

/** Logo for CodeMirror, with the active language's command names and the workspace's procedures. */
const logoLanguage = (commands: ReadonlySet<string>, procedures: ReadonlySet<string>) =>
  StreamLanguage.define<null>({
    tokenTable: { procedure: tags.function(tags.variableName) },
    token(stream) {
      const token = firstToken(stream.string.slice(stream.pos), commands, procedures);
      stream.pos += Math.max(1, token.text.length);
      return STYLES[token.kind] ?? null;
    },
  });

/** A token's colour and styles from CSS variables, which Preferences, Highlighter, may set. */
const styled = (token: string, color: string, weight = '400', style = 'normal') => ({
  color,
  fontWeight: `var(--syntax-${token}-weight, ${weight})`,
  fontStyle: `var(--syntax-${token}-style, ${style})`,
  textDecoration: `var(--syntax-${token}-decoration, none)`,
});

/**
 * The colours of comments, commands, brackets and operands (7.2), from the
 * theme's tokens, so they follow Light, Dark and High contrast.
 */
const logoColours = HighlightStyle.define([
  { tag: tags.keyword, ...styled('command', 'var(--syntax-command)', '600') },
  { tag: tags.function(tags.variableName), color: 'var(--syntax-procedure)' },
  { tag: tags.comment, ...styled('comment', 'var(--syntax-comment, var(--muted))', '400', 'italic') },
  { tag: tags.string, ...styled('word', 'var(--syntax-word)') },
  { tag: tags.variableName, ...styled('variable', 'var(--syntax-variable)') },
  { tag: tags.number, ...styled('number', 'var(--syntax-number)') },
  { tag: [tags.bracket, tags.operator], ...styled('bracket', 'var(--syntax-bracket, var(--muted))') },
]);

export interface EditorOptions {
  readonly commands: ReadonlySet<string>;
  readonly procedures: ReadonlySet<string>;
  readonly highlighting: boolean;
  /** CodeMirror's own words (search panel), in the active language. */
  readonly phrases: Readonly<Record<string, string>>;
}

/** The procedure editor's text area. Its highlighting and words can change while it is open. */
export class LogoEditor {
  readonly view: EditorView;
  private readonly highlighting = new Compartment();
  private readonly words = new Compartment();

  constructor(parent: HTMLElement, text: string, options: EditorOptions) {
    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          // Arabic lines read right to left, each by its own text (section 10.1).
          EditorView.perLineTextDirection.of(true),
          EditorView.lineWrapping,
          this.highlighting.of(this.highlightingFor(options)),
          this.words.of(EditorState.phrases.of(options.phrases)),
          keymap.of([...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
          EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off' }),
        ],
      }),
    });
  }

  private highlightingFor(options: Pick<EditorOptions, 'commands' | 'procedures' | 'highlighting'>): Extension {
    return options.highlighting ? [logoLanguage(options.commands, options.procedures), syntaxHighlighting(logoColours)] : [];
  }

  reconfigure(options: EditorOptions): void {
    this.view.dispatch({
      effects: [this.highlighting.reconfigure(this.highlightingFor(options)), this.words.reconfigure(EditorState.phrases.of(options.phrases))],
    });
  }

  get text(): string {
    return this.view.state.doc.toString();
  }

  set text(text: string) {
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text }, selection: { anchor: 0 } });
  }

  destroy(): void {
    this.view.destroy();
  }
}

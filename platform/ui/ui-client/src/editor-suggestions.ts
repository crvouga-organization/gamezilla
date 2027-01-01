import { assert } from '@platform/assert-shared/singleton';
import type { MarkdownEditorCommand } from '@platform/ui-shared/markdown-editor-types';
import { defaultMarkdownParser } from 'prosemirror-markdown';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Accessor, Setter } from 'solid-js';
import { cleanMarkdownNode } from './safe-markdown';

export type EditorSuggestion = {
  from: number;
  to: number;
  query: string;
  commands: readonly MarkdownEditorCommand[];
};

export function editorSuggestion(
  state: EditorState,
  commands: readonly MarkdownEditorCommand[]
): EditorSuggestion | null {
  const selection = state.selection;
  if (!selection.empty || selection.$from.parent.type.name !== 'paragraph')
    return null;
  const text = selection.$from.parent.textBetween(
    0,
    selection.$from.parentOffset
  );
  const match = /(?:^|\s)\/([a-z]*)$/i.exec(text);
  if (!match) return null;
  const query = (match[1] ?? '').toLowerCase();
  const matches = commands.filter((command) =>
    [command.id, command.label, ...(command.aliases ?? [])].some((name) =>
      name.toLowerCase().startsWith(query)
    )
  );
  if (!matches.length) return null;
  return {
    from: selection.from - query.length - 1,
    to: selection.to,
    query,
    commands: matches,
  };
}

export function applyEditorSuggestion(
  view: EditorView,
  suggestion: EditorSuggestion,
  command: MarkdownEditorCommand
) {
  const content = cleanMarkdownNode(defaultMarkdownParser.parse(command.body));
  const transaction = view.state.tr.replaceWith(
    suggestion.from,
    suggestion.to,
    content.content
  );
  view.dispatch(transaction.scrollIntoView());
  view.focus();
}

type SuggestionKeyOptions = {
  suggestion: Accessor<EditorSuggestion | null>;
  selected: Accessor<number>;
  setSelected: Setter<number>;
  choose: (command: MarkdownEditorCommand) => void;
  dismiss: (match: EditorSuggestion) => void;
  submit: () => void;
};

const SUGGESTION_KEYS: readonly string[] = [
  'ArrowDown',
  'ArrowUp',
  'Enter',
  'Tab',
  'Escape',
];

function cycleIndex(index: number, step: number, length: number): number {
  assert.positiveInteger(
    length,
    'editor suggestion cycle length must be positive'
  );
  return (index + step + length) % length;
}

function applySuggestionKey(
  options: SuggestionKeyOptions,
  match: EditorSuggestion,
  key: string
): void {
  if (key === 'Escape') {
    options.dismiss(match);
    return;
  }
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const step = key === 'ArrowDown' ? 1 : -1;
    options.setSelected((index) =>
      cycleIndex(index, step, match.commands.length)
    );
    return;
  }
  const command = match.commands[options.selected()];
  if (command) options.choose(command);
}

export function suggestionKeyHandler(options: SuggestionKeyOptions) {
  return (event: KeyboardEvent): boolean => {
    if (event.isComposing) return false;
    const match = options.suggestion();
    if (match && SUGGESTION_KEYS.includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      applySuggestionKey(options, match, event.key);
      return true;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      options.submit();
      return true;
    }
    return false;
  };
}

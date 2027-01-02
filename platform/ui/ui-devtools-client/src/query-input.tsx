import { createSteadyEffect } from '@platform/clock-client/steady';
import { asLocalized } from '@platform/i18n-shared/localized-string';
import { SuggestionList } from '@platform/ui-client/suggestion-list';
import { CodeEditor } from '@platform/ui-inspection-client/code-editor';
import type {
  CodeSelection,
  CodeToken,
} from '@platform/ui-inspection-client/code-editor-types';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { WebKeyboardEventLike } from '@platform/ui-shared/match';
import { isMacPlatform } from '@platform/ui-shared/match';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  createUniqueId,
  Show,
} from 'solid-js';
import type { CellRequest } from './notebook';
import type { CompletionResult } from './query-completion';
import { applyCompletion, completeAt } from './query-completion';
import { queryCommand } from './query-keys';

type SqlCellEditorProps = {
  readonly sql: Accessor<string>;
  readonly index: Accessor<number>;
  readonly onChangeSql: (sql: string) => void;
  readonly tokenize: (src: string) => readonly CodeToken[];
  readonly completion: Accessor<CompletionResult | null>;
  readonly compIndex: Accessor<number>;
  readonly setCompIndex: (n: number) => void;
  readonly selection: Accessor<CodeSelection>;
  readonly setSelection: (s: CodeSelection) => void;
  readonly run: (andNext: boolean) => Promise<void>;
  readonly focus: (active: boolean) => void;
  readonly dismiss: () => void;
  readonly leave: () => boolean;
};

function accept(
  props: SqlCellEditorProps,
  completion: CompletionResult,
  label: string
) {
  const { next, caret } = applyCompletion(props.sql(), completion, label);
  props.onChangeSql(next);
  props.setSelection({ start: caret, end: caret });
  props.dismiss();
}

function handleKey(
  props: SqlCellEditorProps,
  ev: WebKeyboardEventLike
): boolean {
  const completion = props.completion();
  const mode = completion
    ? 'suggesting'
    : props.leave()
      ? 'dismissed'
      : 'editing';
  const command = queryCommand(ev, mode, isMacPlatform());
  switch (command) {
    case 'native':
      return false;
    case 'dismiss':
      props.dismiss();
      break;
    case 'run':
    case 'advance':
      void props.run(command === 'advance');
      break;
    case 'indent': {
      const { start, end } = props.selection();
      const sql = props.sql();
      props.onChangeSql(sql.slice(0, start) + '  ' + sql.slice(end));
      props.setSelection({ start: start + 2, end: start + 2 });
      break;
    }
    default:
      if (completion) navigate(props, completion, command);
  }
  return true;
}

function navigate(
  props: SqlCellEditorProps,
  completion: CompletionResult,
  command: 'next' | 'previous' | 'pick'
) {
  const index = props.compIndex();
  const choices = completion.candidates;
  if (command === 'pick') {
    const item = choices[index] ?? choices[0];
    if (item) accept(props, completion, item.label);
    return;
  }
  const offset = command === 'next' ? 1 : -1;
  props.setCompIndex(Math.min(choices.length - 1, Math.max(0, index + offset)));
}

function SqlCellEditor(props: SqlCellEditorProps): JSX.Element {
  const list = createUniqueId();
  return (
    <Section purpose="query">
      <CodeEditor
        value={props.sql()}
        onChangeText={props.onChangeSql}
        tokenize={props.tokenize}
        help={asLocalized(
          'Tab indents or accepts a suggestion. Press Escape then Tab to leave the editor.'
        )}
        onFocusChange={props.focus}
        onKeyDown={(ev) => handleKey(props, ev)}
        onSelectionChange={props.setSelection}
        minLines={3}
        aria-label={asLocalized(`SQL cell ${props.index() + 1}`)}
        suggestions={
          props.completion()
            ? { list, active: `${list}-${props.compIndex()}` }
            : undefined
        }
        trailing={
          <Show when={props.completion()}>
            {(result) => (
              <SuggestionList
                listId={list}
                aria-label="SQL completions"
                items={result().candidates.map((candidate) => ({
                  key: candidate.label,
                  label: candidate.label,
                  detail: candidate.kind,
                }))}
                highlighted={props.compIndex()}
                onPick={(label) => accept(props, result(), label)}
                onHighlight={props.setCompIndex}
              />
            )}
          </Show>
        }
      />
    </Section>
  );
}

function useInsertion(
  props: CellRequest,
  selection: Accessor<CodeSelection>,
  select: (selection: CodeSelection) => void
) {
  const { onRegisterInsert, onChangeSql } = props;
  createSteadyEffect(props.focused, (focused) => {
    if (!focused) return undefined;
    onRegisterInsert({
      insertAtCaret(text) {
        const { start, end } = selection();
        const sql = props.cell().sql;
        onChangeSql(sql.slice(0, start) + text + sql.slice(end));
        select({ start: start + text.length, end: start + text.length });
      },
      setSql: onChangeSql,
    });
    return () => onRegisterInsert(null);
  });
}

/** Edit a query using the available completions and report requests to run it. */
export function QueryInput(props: CellRequest): JSX.Element {
  const [selection, setSelection] = createSignal<CodeSelection>({
    start: 0,
    end: 0,
  });
  const [index, setIndex] = createSignal(0);
  const [dismissed, setDismissed] = createSignal(false);
  const [editing, setEditing] = createSignal(false);
  const sql = () => props.cell().sql;
  useInsertion(props, selection, setSelection);
  const suggestions = createMemo(() =>
    editing() && !dismissed()
      ? completeAt(sql(), selection().start, props.catalog())
      : null
  );
  const focus = (active: boolean) => {
    setEditing(active);
    if (active) {
      props.onFocus();
      setDismissed(false);
    }
  };
  const change = (next: string) => {
    setDismissed(false);
    props.onFocus();
    props.onChangeSql(next);
    setIndex(0);
  };
  const dismiss = () => {
    setDismissed(true);
    setIndex(0);
  };
  return (
    <SqlCellEditor
      sql={sql}
      index={props.index}
      onChangeSql={change}
      tokenize={props.tokenize}
      selection={selection}
      setSelection={(value) => setSelection(value)}
      run={props.run}
      focus={focus}
      compIndex={() =>
        Math.min(index(), (suggestions()?.candidates.length ?? 1) - 1)
      }
      setCompIndex={(value) => setIndex(value)}
      completion={suggestions}
      dismiss={dismiss}
      leave={dismissed}
    />
  );
}

import { expect, test } from 'bun:test';
import { createSignal, flush, untrack } from 'solid-js';
import type { QueryInsert } from '../src/notebook';
import { QueryInput } from '../src/query-input';
import { renderUi } from './render';

test('names inserted one after another stand in that order', () => {
  const [sql, setSql] = createSignal('', { ownedWrite: true });
  const nothing = (): undefined => undefined;
  let caret: QueryInsert | null = null;
  const view = renderUi(() => (
    <QueryInput
      cell={() => ({ sql: sql(), live: false })}
      index={() => 0}
      total={() => 1}
      focused={() => true}
      onFocus={nothing}
      onChangeSql={(next) => setSql(next)}
      onToggleLive={nothing}
      onMove={nothing}
      onRemove={nothing}
      onAddBelow={nothing}
      onDuplicate={nothing}
      onRegisterInsert={(api) => {
        caret = api;
      }}
      run={() => Promise.resolve()}
      catalog={() => ({ keywords: [], tables: [], columns: [] })}
      tokenize={() => []}
      result={null}
    />
  ));
  flush();
  const insert = (text: string): void => {
    caret?.insertAtCaret(text);
    flush();
  };
  try {
    insert('id,');
    insert('name');
    expect(untrack(sql)).toBe('id,name');
  } finally {
    view.unmount();
  }
});

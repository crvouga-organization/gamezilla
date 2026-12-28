import { expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import { createRecordingClipboard } from '@platform/device-shared/clipboard';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  FeedbackRecorder,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { createEmptyNotebook } from '@product/test-console-client/notebook-doc';
import { createNotebookStore } from '@product/test-console-client/notebook-store';
import { NotebookStoreProvider } from '@product/test-console-client/notebook-store-context';
import { SqlNotebookPane } from '@product/test-console-client/sql-notebook-pane';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function delayedSql() {
  const gate = Promise.withResolvers<void>();
  const executed: string[] = [];
  let pending: Promise<unknown> | undefined;
  const client: SqlClient = {
    async connect() {},
    async disconnect() {},
    async query(query) {
      if (!query.sql.includes('sqlite_master')) {
        executed.push(query.sql);
        await gate.promise;
      }
      return [];
    },
    async run() {
      throw new Error('Unexpected write');
    },
    prepare() {
      throw new Error('Unexpected prepare');
    },
    transaction: (fn) => (pending = fn(client)),
  };
  return {
    client,
    executed,
    async finish() {
      gate.resolve();
      await pending;
    },
  };
}

async function openNotebook() {
  const time = createHarnessClock();
  const storage = new ObjectStoreImplInMemory();
  const store = createNotebookStore(storage);
  for (const nodeId of ['one', 'two']) {
    await store.save(
      createEmptyNotebook({
        nodeId,
        cellId: 'id',
        starterSql: nodeId === 'one' ? 'SELECT 1' : 'SELECT 2',
      })
    );
  }
  const [nodeId, change] = createSignal('one');
  const sql = delayedSql();
  const clipboard = createRecordingClipboard();
  const cues: string[] = [];
  let next = 0;
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'new-' + String(++next)} random={() => 0}>
        <ClipboardProvider value={clipboard}>
          <FeedbackRecorder record={(cue) => cues.push(cue)}>
            <TaskContext
              scope="application"
              viewport={{ width: 390, height: 844 }}
            >
              <NotebookStoreProvider store={storage}>
                <SqlNotebookPane nodeId={nodeId()} sqlClient={sql.client} />
              </NotebookStoreProvider>
            </TaskContext>
          </FeedbackRecorder>
        </ClipboardProvider>
      </IdProvider>
    </ClockProvider>
  ));
  const run = async (value: string) => {
    const input = await view.findByDisplayValue(value);
    input.focus();
    flush();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    flush();
  };
  return { time, sql, view, run, change, store, clipboard, cues };
}

test('Copy notebook JSON writes the open notebook once and confirms the write', async () => {
  const { view, store, clipboard, cues } = await openNotebook();
  try {
    await view.findByDisplayValue('SELECT 1');
    view.getByRole('button', { name: 'Notebook menu' }).click();
    (await view.findByText('Copy notebook JSON')).click();
    expect(await screen.findByText('Copied notebook JSON')).toBeVisible();
    expect(clipboard.writes).toEqual([JSON.stringify(await store.load('one'))]);
    expect(cues.filter((cue) => cue === 'copy')).toHaveLength(1);
  } finally {
    cleanup();
  }
});

test('Run and Next finishes in the originating notebook only', async () => {
  const check = observeSolidDiagnostics();
  try {
    const { view, sql, run, change, time, store } = await openNotebook();
    await run('SELECT 1');
    expect(sql.executed).toEqual(['SELECT 1']);
    change('two');
    flush();
    await view.findByDisplayValue('SELECT 2');
    await sql.finish();
    flush();
    expect(view.queryByLabelText('SQL cell 2')).toBeNull();
    await run('SELECT 2');
    expect(sql.executed).toEqual(['SELECT 1', 'SELECT 2']);
    await view.findByLabelText('SQL cell 2');
    flush();
    time.clock.advance(301);
    await waitFor(async () =>
      expect((await store.load('two'))?.cells).toEqual([
        { id: 'id', sql: 'SELECT 2', live: false },
        { id: 'new-1', sql: '', live: false },
      ])
    );
    expect((await store.load('one'))?.cells).toHaveLength(1);
  } finally {
    cleanup();
    check();
  }
});

test('deleting the last query asks first, supports Escape and leaves an editable cell', async () => {
  const { view, time, store } = await openNotebook();
  try {
    await view.findByDisplayValue('SELECT 1');
    const remove = view.getByRole('button', { name: 'Delete cell' });
    remove.focus();
    remove.click();
    flush();
    const prompt = view.getByRole('dialog');
    expect(prompt).toHaveTextContent('Delete cell 1?');
    expect(view.getByDisplayValue('SELECT 1')).toBeTruthy();
    fireEvent.keyDown(prompt, { key: 'Escape' });
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
    expect(view.getByDisplayValue('SELECT 1')).toBeTruthy();
    remove.click();
    flush();
    within(view.getByRole('dialog'))
      .getByRole('button', { name: 'Delete cell' })
      .click();
    flush();
    expect(view.getByLabelText('SQL cell 1')).toHaveValue('');
    time.clock.advance(301);
    await waitFor(async () =>
      expect((await store.load('one'))?.cells).toEqual([
        { id: 'new-1', sql: '', live: false },
      ])
    );
    expect((await store.load('two'))?.cells[0]?.sql).toBe('SELECT 2');
  } finally {
    cleanup();
  }
});

test('clearing a notebook leaves its queries in place until confirmed', async () => {
  const { view, time, store } = await openNotebook();
  const requestClear = async () => {
    view.getByRole('button', { name: 'Notebook menu' }).click();
    (await view.findByText('Clear notebook')).click();
    return within(await view.findByRole('dialog', { name: 'Clear notebook?' }));
  };
  try {
    await view.findByDisplayValue('SELECT 1');
    view.getByRole('button', { name: 'Duplicate' }).click();
    flush();
    expect(view.getAllByDisplayValue('SELECT 1')).toHaveLength(2);
    (await requestClear()).getByRole('button', { name: 'Cancel' }).click();
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
    expect(view.getAllByDisplayValue('SELECT 1')).toHaveLength(2);
    (await requestClear())
      .getByRole('button', { name: 'Clear notebook' })
      .click();
    flush();
    expect(view.queryByDisplayValue('SELECT 1')).toBeNull();
    expect(view.queryByLabelText('SQL cell 2')).toBeNull();
    time.clock.advance(301);
    await waitFor(async () =>
      expect((await store.load('one'))?.cells[0]?.sql).toContain(
        'sqlite_master'
      )
    );
    expect((await store.load('two'))?.cells[0]?.sql).toBe('SELECT 2');
  } finally {
    cleanup();
  }
});

test('switching notebooks dismisses a pending deletion even when cell IDs match', async () => {
  const { view, change, store } = await openNotebook();
  try {
    await view.findByDisplayValue('SELECT 1');
    view.getByRole('button', { name: 'Delete cell' }).click();
    await view.findByRole('dialog', { name: 'Delete cell 1?' });
    change('two');
    flush();
    await view.findByDisplayValue('SELECT 2');
    expect(view.queryByRole('dialog')).toBeNull();
    expect((await store.load('one'))?.cells[0]?.sql).toBe('SELECT 1');
    expect((await store.load('two'))?.cells[0]?.sql).toBe('SELECT 2');
  } finally {
    cleanup();
  }
});

import { expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createEmptyNotebook } from '@platform/harness-console-client/notebook-doc';
import { createNotebookStore } from '@platform/harness-console-client/notebook-store';
import { NotebookStoreProvider } from '@platform/harness-console-client/notebook-store-context';
import { SqlNotebookPane } from '@platform/harness-console-client/sql-notebook-pane';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { cleanup, fireEvent, waitFor } from '@solidjs/testing-library';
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
  let next = 0;
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'new-' + String(++next)} random={() => 0}>
        <TaskContext scope="content">
          <NotebookStoreProvider store={storage}>
            <SqlNotebookPane nodeId={nodeId()} sqlClient={sql.client} />
          </NotebookStoreProvider>
        </TaskContext>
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
  return { time, sql, view, run, change, store };
}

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

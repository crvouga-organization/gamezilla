import { expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createEmptyNotebook } from '@pkgs/harness-console-client-ts/notebook-doc';
import { createNotebookStore } from '@pkgs/harness-console-client-ts/notebook-store';
import { NotebookStoreProvider } from '@pkgs/harness-console-client-ts/notebook-store-context';
import { SqlNotebookPane } from '@pkgs/harness-console-client-ts/sql-notebook-pane';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, fireEvent, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function delayedSql() {
  const gate = Promise.withResolvers<undefined>();
  const executed: string[] = [];
  let pending: Promise<unknown> | undefined;
  const client: SqlClient = {
    connect() {
      return Promise.resolve();
    },
    disconnect() {
      return Promise.resolve();
    },
    async query(query) {
      if (!query.sql.includes('sqlite_master')) {
        executed.push(query.sql);
        await gate.promise;
      }
      return [];
    },
    run() {
      return Promise.reject(new Error('Unexpected write'));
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
      gate.resolve(undefined);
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

import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createEmptyNotebook } from '@pkgs/harness-console-client-ts/notebook-doc';
import { createNotebookStore } from '@pkgs/harness-console-client-ts/notebook-store';
import { NotebookStoreProvider } from '@pkgs/harness-console-client-ts/notebook-store-context';
import { useNotebookDoc } from '@pkgs/harness-console-client-ts/use-notebook-doc';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function documentFor(starterSql: string, nodeId = 'one') {
  return createEmptyNotebook({ nodeId, cellId: 'id', starterSql });
}

async function mountNotebook() {
  const time = createHarnessClock();
  const first = new ObjectStoreImplInMemory();
  const second = new ObjectStoreImplInMemory();
  const a = createNotebookStore(first);
  const b = createNotebookStore(second);
  await a.save(documentFor('select 1'));
  await a.save(documentFor('select 2', 'two'));
  await b.save(documentFor('select 3'));
  const [storage, change] = createSignal(first);
  const [nodeId, setNodeId] = createSignal('one');
  const [active, setActive] = createSignal(true);
  let notebook: ReturnType<typeof useNotebookDoc> | undefined;
  function Editor() {
    notebook = useNotebookDoc({ nodeId, active, dialect: () => 'sqlite' });
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'id'} random={() => 0}>
        <NotebookStoreProvider store={storage()}>
          <Editor />
        </NotebookStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  const ready = async (sql: string, id = 'one') =>
    waitFor(() => {
      flush();
      expect(notebook?.state()).toEqual({
        status: 'ready',
        doc: documentFor(sql, id),
      });
    });
  await ready('select 1');
  if (!notebook) throw new Error('missing editor');
  return {
    notebook,
    time,
    a,
    b,
    switchStore: () => change(second),
    setNodeId,
    setActive,
    ready,
    view,
  };
}

test('a pending SQL edit stays in its original store after the provider changes', async () => {
  const { notebook, time, a, b, switchStore, ready } = await mountNotebook();
  notebook.setDoc(documentFor('select 42'));
  switchStore();
  flush();
  time.clock.advance(301);
  await waitFor(async () =>
    expect(await a.load('one')).toEqual(documentFor('select 42'))
  );
  expect(await b.load('one')).toEqual(documentFor('select 3'));
  await ready('select 3');
});

test('editing the next node before debounce retains both edits', async () => {
  const { notebook, time, a, setNodeId, ready } = await mountNotebook();
  notebook.setDoc(documentFor('select 10'));
  setNodeId('two');
  await ready('select 2', 'two');
  notebook.setDoc(documentFor('select 20', 'two'));
  time.clock.advance(301);
  await waitFor(async () =>
    expect(await a.load('two')).toEqual(documentFor('select 20', 'two'))
  );
  expect(await a.load('one')).toEqual(documentFor('select 10'));
});

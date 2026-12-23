import { useClock } from '@pkgs/clock-client-ts/solid';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { executeSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import type { QueryInsert as CellInsertApi } from '@pkgs/ui-devtools-client-ts/notebook';
import { Notebook } from '@pkgs/ui-devtools-client-ts/notebook';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Failure, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  type Setter,
  Show,
  Switch,
} from 'solid-js';
import { writeClipboard } from './copy-to-clipboard';
import type { SqlNotebookCell, SqlNotebookDoc } from './notebook-doc';
import {
  addCellAfter,
  duplicateCell,
  encodeNotebookDoc,
  moveCell,
  removeCell,
  setCellSql,
  toggleLive,
} from './notebook-doc';
import type { SqlCellRun } from './run-sql-cell';
import { runSqlCell } from './run-sql-cell';
import { SqlCell } from './sql-cell';
import type { SqlDialect } from './sql-dialect';
import { detectSqlDialect } from './sql-dialect';
import type { NotebookDocSetter, NotebookDocState } from './use-notebook-doc';
import { useNotebookDoc } from './use-notebook-doc';
import type { SchemaIndex, SchemaWakeSubscribe } from './use-schema-index';
import { useSchemaIndex } from './use-schema-index';

export function SqlNotebookPane(props: {
  readonly sqlClient: SqlClient;
  readonly nodeId: string;
  readonly active?: boolean;
  readonly reloadToken?: number;
  readonly subscribeDomainWake?: SchemaWakeSubscribe;
}): JSX.Element {
  const active = () => props.active ?? true;
  const reloadToken = () => props.reloadToken ?? 0;
  const nodeId = () => props.nodeId;
  const dialect = (): SqlDialect => detectSqlDialect(props.sqlClient);
  const subscribeDomainWake = () => props.subscribeDomainWake;
  const nb = useNotebookDoc({ nodeId, dialect, active });
  const schema = useSchemaIndex({
    sqlClient: () => props.sqlClient,
    active,
    reloadToken,
    subscribeDomainWake,
  });

  return (
    <Section purpose="workspace">
      <NotebookLoadStatus state={nb.state} reload={nb.reload} />
      <Show when={readyDoc(nb.state)}>
        {(doc) => (
          <ReadyNotebook
            doc={doc}
            setDoc={nb.setDoc}
            resetDoc={nb.resetDoc}
            sqlClient={props.sqlClient}
            dialect={dialect}
            schema={schema}
            active={active}
            reloadToken={reloadToken}
            subscribeDomainWake={subscribeDomainWake}
          />
        )}
      </Show>
    </Section>
  );
}

function readyDoc(state: Accessor<NotebookDocState>): SqlNotebookDoc | null {
  const s = state();
  return s.status === 'ready' ? s.doc : null;
}

function errorMessageOf(state: NotebookDocState): string | null {
  return state.status === 'error' ? state.message : null;
}

function NotebookLoadStatus(props: {
  readonly state: Accessor<NotebookDocState>;
  readonly reload: () => void;
}): JSX.Element {
  const errorMessage = () => errorMessageOf(props.state());
  return (
    <Switch>
      <Match when={props.state().status === 'loading'}>
        <NotebookStatus>
          <Loading scope="section" caption="Loading notebook…" />
        </NotebookStatus>
      </Match>
      <Match when={errorMessage() != null}>
        <NotebookStatus>
          <Failure
            scope="page"
            title="Notebook error"
            body={errorMessage() ?? ''}
            retry={{ label: 'Reload notebook', onClick: props.reload }}
          />
        </NotebookStatus>
      </Match>
    </Switch>
  );
}

function NotebookStatus(props: { readonly children: JSX.Element }) {
  return <Section purpose="notebook">{props.children}</Section>;
}

type NotebookRequest = {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly setDoc: NotebookDocSetter;
  readonly resetDoc: () => void;
  readonly sqlClient: SqlClient;
  readonly dialect: Accessor<SqlDialect>;
  readonly schema: SchemaIndex;
  readonly active: Accessor<boolean>;
  readonly reloadToken: Accessor<number>;
  readonly subscribeDomainWake: Accessor<SchemaWakeSubscribe | undefined>;
};
function ReadyNotebook(props: NotebookRequest): JSX.Element {
  const createId = useCreateId();
  const clock = useClock();
  const [results, setResults] = createSignal<
    Readonly<Record<string, SqlCellRun>>
  >({});
  const [focusId, setFocusId] = createSignal<string | null>(null);
  const insertApi: { current: CellInsertApi | null } = { current: null };

  useLiveRerun({
    doc: () => props.doc(),
    sqlClient: () => props.sqlClient,
    clock,
    setResults,
    reloadToken: () => props.reloadToken(),
    active: () => props.active(),
    subscribeDomainWake: () => props.subscribeDomainWake(),
  });

  const actions = useNotebookActions({
    doc: () => props.doc(),
    setDoc: (next) => props.setDoc(next),
    resetDoc: () => props.resetDoc(),
    sqlClient: () => props.sqlClient,
    clock,
    createId,
    setResults,
    focusId,
    setFocusId,
    insertApi,
  });

  return (
    <Notebook
      dialect={props.dialect}
      onRunAll={actions.toolbar.onRunAll}
      onAddCell={actions.toolbar.onAddCell}
      onClearResults={actions.toolbar.onClearResults}
      onClearNotebook={actions.toolbar.onClearNotebook}
      onExport={actions.toolbar.onExport}
      schema={props.schema}
      onInsertTable={actions.schema.onInsertTable}
      onInsertColumn={actions.schema.onInsertColumn}
    >
      <NotebookCells
        doc={props.doc}
        setDoc={props.setDoc}
        sqlClient={props.sqlClient}
        dialect={props.dialect}
        schema={props.schema}
        results={results}
        setResults={setResults}
        focusId={focusId}
        setFocusId={setFocusId}
        createId={createId}
        insertApi={insertApi}
      />
    </Notebook>
  );
}

type ResultsMap = Readonly<Record<string, SqlCellRun>>;

type NotebookActionArgs = {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly setDoc: NotebookDocSetter;
  readonly resetDoc: () => void;
  readonly sqlClient: Accessor<SqlClient>;
  readonly clock: { now: () => number };
  readonly createId: () => string;
  readonly setResults: Setter<ResultsMap>;
  readonly focusId: Accessor<string | null>;
  readonly setFocusId: Setter<string | null>;
  readonly insertApi: { current: CellInsertApi | null };
};

function useNotebookActions(args: NotebookActionArgs) {
  return {
    toolbar: toolbarActions(args),
    schema: schemaActions(args),
  };
}

function toolbarActions(args: NotebookActionArgs) {
  const { doc, setDoc, resetDoc, sqlClient, clock, createId, setResults } =
    args;
  return {
    onRunAll: () =>
      void runAllCells({ doc, sqlClient: sqlClient(), clock, setResults }),
    onAddCell: () =>
      setDoc((prev) =>
        addCellAfter({
          doc: prev,
          afterId: prev.cells[prev.cells.length - 1]?.id ?? null,
          cell: { id: createId(), sql: '', live: false },
        })
      ),
    onClearResults: () => setResults({}),
    onClearNotebook: resetDoc,
    onExport: () => {
      void writeClipboard(encodeNotebookDoc(doc()));
    },
  };
}

function schemaActions(args: NotebookActionArgs) {
  const { setDoc, createId, focusId, setFocusId, insertApi } = args;
  return {
    onInsertTable: (table: string) => {
      const id = createId();
      setDoc((prev) =>
        addCellAfter({
          doc: prev,
          afterId: focusId() ?? prev.cells[prev.cells.length - 1]?.id ?? null,
          cell: {
            id,
            sql: `SELECT * FROM ${table} LIMIT 100;`,
            live: false,
          },
        })
      );
      setFocusId(id);
    },
    onInsertColumn: (column: string) => {
      insertApi.current?.insertAtCaret(column);
    },
  };
}

type NotebookCellsProps = {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly setDoc: NotebookDocSetter;
  readonly sqlClient: SqlClient;
  readonly dialect: Accessor<SqlDialect>;
  readonly schema: SchemaIndex;
  readonly results: Accessor<ResultsMap>;
  readonly setResults: Setter<ResultsMap>;
  readonly focusId: Accessor<string | null>;
  readonly setFocusId: Setter<string | null>;
  readonly createId: () => string;
  readonly insertApi: { current: CellInsertApi | null };
};

function NotebookCells(props: NotebookCellsProps): JSX.Element {
  const cellIds = createMemo(() => props.doc().cells.map((c) => c.id));
  return (
    <Region purpose="notebook">
      <For each={cellIds()}>
        {(id) => <NotebookCell notebook={props} id={id} />}
      </For>
    </Region>
  );
}

function NotebookCell(
  props: { readonly notebook: NotebookCellsProps } & { readonly id: string }
) {
  const cell = () =>
    props.notebook.doc().cells.find((c) => c.id === props.id) ??
    missingCell(props.id);
  return (
    <SqlCell
      cell={cell}
      index={() =>
        props.notebook.doc().cells.findIndex((c) => c.id === props.id)
      }
      total={() => props.notebook.doc().cells.length}
      sqlClient={props.notebook.sqlClient}
      dialect={props.notebook.dialect}
      schema={props.notebook.schema}
      result={() => props.notebook.results()[props.id] ?? null}
      focused={() => props.notebook.focusId() === props.id}
      onFocus={() => props.notebook.setFocusId(props.id)}
      onChangeSql={(sql) => {
        const id = props.id;
        props.notebook.setDoc((prev) => setCellSql(prev, id, sql));
      }}
      onToggleLive={() => {
        const id = props.id;
        props.notebook.setDoc((prev) => toggleLive(prev, id));
      }}
      onRun={(run) => {
        const id = props.id;
        props.notebook.setResults((prev) => ({ ...prev, [id]: run }));
      }}
      onRunAndNext={(run) => runAndAdvanceCell(props.notebook, props.id, run)}
      onAddBelow={() => appendCellAfter(props.notebook, props.id)}
      onRemove={() => removeCellAndResult(props.notebook, props.id)}
      onMove={(dir) => {
        const id = props.id;
        props.notebook.setDoc((prev) => moveCell(prev, id, dir));
      }}
      onDuplicate={() => duplicateNotebookCell(props.notebook, props.id)}
      onRegisterInsert={(api) => {
        props.notebook.insertApi.current = api;
      }}
    />
  );
}

function runAndAdvanceCell(
  props: NotebookCellsProps,
  id: string,
  run: SqlCellRun
): void {
  handleRunAndNext({
    doc: props.doc,
    cellId: id,
    run,
    createId: props.createId,
    setDoc: props.setDoc,
    setResults: props.setResults,
    setFocusId: props.setFocusId,
  });
}

function appendCellAfter(props: NotebookCellsProps, id: string): void {
  props.setDoc((prev) =>
    addCellAfter({
      doc: prev,
      afterId: id,
      cell: { id: props.createId(), sql: '', live: false },
    })
  );
}

function duplicateNotebookCell(props: NotebookCellsProps, id: string): void {
  props.setDoc((prev) =>
    duplicateCell({ doc: prev, cellId: id, newId: props.createId() })
  );
}

function removeCellAndResult(props: NotebookCellsProps, id: string): void {
  props.setDoc((prev) => removeCell(prev, id));
  props.setResults((prev) =>
    Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id))
  );
}

function useLiveRerun(args: {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly sqlClient: Accessor<SqlClient>;
  readonly clock: { now: () => number };
  readonly setResults: Setter<ResultsMap>;
  readonly reloadToken: Accessor<number>;
  readonly active: Accessor<boolean>;
  readonly subscribeDomainWake: Accessor<SchemaWakeSubscribe | undefined>;
}): void {
  const {
    doc,
    sqlClient,
    clock,
    setResults,
    reloadToken,
    active,
    subscribeDomainWake,
  } = args;
  const liveCount = createMemo(() => doc().cells.filter((c) => c.live).length);
  const rerunLive = (
    client: SqlClient,
    cells: readonly SqlNotebookCell[]
  ): void => {
    for (const cell of cells) {
      if (!cell.live) continue;
      void runSqlCell({
        execute: (statements) => executeSqlStatements(client, statements),
        sql: cell.sql,
        now: () => clock.now(),
      }).then((run) => {
        setResults((prev) => ({ ...prev, [cell.id]: run }));
      });
    }
  };
  const live = createMemo(() =>
    active() ? { client: sqlClient(), cells: doc().cells } : null
  );

  createEffect(
    () => ({ token: reloadToken(), wanted: live() }),
    ({ wanted }) => {
      if (wanted !== null) rerunLive(wanted.client, wanted.cells);
    }
  );

  createEffect(
    () => {
      const subscribe = subscribeDomainWake();
      const wanted = live();
      if (wanted === null || subscribe === undefined || liveCount() === 0)
        return null;
      return { subscribe, wanted };
    },
    (wake) => {
      if (wake === null) return;
      return wake.subscribe(() => {
        rerunLive(wake.wanted.client, wake.wanted.cells);
      });
    }
  );
}

async function runAllCells(args: {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly sqlClient: SqlClient;
  readonly clock: { now: () => number };
  readonly setResults: Setter<ResultsMap>;
}): Promise<void> {
  const next: Record<string, SqlCellRun> = {};
  for (const cell of args.doc().cells) {
    next[cell.id] = await runSqlCell({
      execute: (statements) => executeSqlStatements(args.sqlClient, statements),
      sql: cell.sql,
      now: () => args.clock.now(),
    });
  }
  args.setResults(next);
}

function handleRunAndNext(args: {
  readonly doc: Accessor<SqlNotebookDoc>;
  readonly cellId: string;
  readonly run: SqlCellRun;
  readonly createId: () => string;
  readonly setDoc: NotebookDocSetter;
  readonly setResults: Setter<ResultsMap>;
  readonly setFocusId: Setter<string | null>;
}): void {
  const { doc, cellId, run, createId, setDoc, setResults, setFocusId } = args;
  setResults((prev) => ({ ...prev, [cellId]: run }));
  const idx = doc().cells.findIndex((c) => c.id === cellId);
  const next = doc().cells[idx + 1];
  if (next != null) {
    setFocusId(next.id);
    return;
  }
  const id = createId();
  setDoc((prev) =>
    addCellAfter({
      doc: prev,
      afterId: cellId,
      cell: { id, sql: '', live: false },
    })
  );
  setFocusId(id);
}

function missingCell(id: string): SqlNotebookCell {
  return { id, sql: '', live: false };
}

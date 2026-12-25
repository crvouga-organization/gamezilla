import { useClock } from '@pkgs/clock-client-ts/solid';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { executeSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import type { QueryInsert as CellInsertApi } from '@pkgs/ui-devtools-client-ts/notebook';
import { QueryCell } from '@pkgs/ui-devtools-client-ts/notebook';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, onCleanup, Show } from 'solid-js';
import type { SqlNotebookCell } from './notebook-doc';
import type { SqlCellRun } from './run-sql-cell';
import { runSqlCell } from './run-sql-cell';
import { SqlCellResults } from './sql-cell-results';
import type { SqlDialect } from './sql-dialect';
import { sqlKeywordsForDialect } from './sql-dialect';
import { tokenizeSql } from './sql-tokenize';
import type { SchemaIndex } from './use-schema-index';

type SqlCellRenderProps = {
  readonly cell: Accessor<SqlNotebookCell>;
  readonly index: Accessor<number>;
  readonly total: Accessor<number>;
  readonly sqlClient: SqlClient;
  readonly dialect: Accessor<SqlDialect>;
  readonly schema: SchemaIndex;
  readonly result: Accessor<SqlCellRun | null>;
  readonly focused: Accessor<boolean>;
  readonly onFocus: () => void;
  readonly onChangeSql: (sql: string) => void;
  readonly onToggleLive: () => void;
  readonly onRun: (run: SqlCellRun) => void;
  readonly onRunAndNext: (run: SqlCellRun) => void;
  readonly onAddBelow: () => void;
  readonly onRemove: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onDuplicate: () => void;
  readonly onRegisterInsert: (api: CellInsertApi | null) => void;
};

export function SqlCell(props: SqlCellRenderProps): JSX.Element {
  const clock = useClock();
  const run = createCellRunner(props, () => clock.now());
  const catalog = createMemo(() => ({
    keywords: sqlKeywordsForDialect(props.dialect()),
    tables: props.schema.tables().map((t) => t.name),
    columns: props.schema.allColumns(),
  }));

  return (
    <QueryCell
      cell={props.cell}
      index={props.index}
      total={props.total}
      focused={props.focused}
      onFocus={props.onFocus}
      onChangeSql={props.onChangeSql}
      onToggleLive={props.onToggleLive}
      onMove={props.onMove}
      onRemove={props.onRemove}
      onAddBelow={props.onAddBelow}
      onDuplicate={props.onDuplicate}
      onRegisterInsert={props.onRegisterInsert}
      run={run}
      catalog={catalog}
      tokenize={(src) => tokenizeSql(src, props.dialect())}
      result={
        <Show when={props.result()}>
          {(result) => (
            <SqlCellResults
              results={() => result().statements}
              elapsedMs={() => result().durationMs}
              error={() => result().error}
            />
          )}
        </Show>
      }
    />
  );
}
function createCellRunner(
  props: SqlCellRenderProps,
  now: () => number
): (andNext: boolean) => Promise<void> {
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  return async (andNext) => {
    const out = await runSqlCell({
      execute: (statements) =>
        executeSqlStatements(props.sqlClient, statements),
      sql: props.cell().sql,
      now,
    });
    if (disposed) return;
    if (andNext) props.onRunAndNext(out);
    else props.onRun(out);
  };
}

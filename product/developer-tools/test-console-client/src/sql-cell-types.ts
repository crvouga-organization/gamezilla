import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { QueryInsert } from '@platform/ui-devtools-client/notebook';
import type { SqlNotebookCell } from './notebook-doc';
import type { SqlCellRun } from './run-sql-cell';
import type { SqlDialect } from './sql-dialect';
import type { SchemaIndex } from './use-schema-index';

export type SqlCellProps = {
  readonly cell: SqlNotebookCell;
  readonly index: number;
  readonly total: number;
  readonly sqlClient: SqlClient;
  readonly dialect: SqlDialect;
  readonly schema: SchemaIndex;
  readonly result: SqlCellRun | null;
  readonly focused: boolean;
  readonly onFocus: () => void;
  readonly onChangeSql: (sql: string) => void;
  readonly onToggleLive: () => void;
  readonly onRun: (run: SqlCellRun) => void;
  readonly onRunAndNext: (run: SqlCellRun) => void;
  readonly onAddBelow: () => void;
  readonly onRemove: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onDuplicate: () => void;
  readonly onRegisterInsert: (api: QueryInsert | null) => void;
};

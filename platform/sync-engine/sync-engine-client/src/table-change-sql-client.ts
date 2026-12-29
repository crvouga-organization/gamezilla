import {
  attachQueryProjector,
  copyPipelinedCommit,
  type PreparedStatement,
  queryProjector,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import { transactionProgramPreparers } from '@platform/sql-client-shared/statements';
import type { Sql } from '@platform/sql-shared/sql';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { bindTxToDb } from './merge-upsert';

function changedTable(sqlText: string): string | null {
  const match =
    /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+["`[]?([a-z_][a-z0-9_]*)/iu.exec(
      sqlText
    );
  return match?.[1] ?? null;
}

function recordChange(changed: Set<string>, query: Sql<unknown>): void {
  const table = changedTable(query.sql);
  if (table !== null) changed.add(table);
}

function trackedPrepared<T extends Record<string, unknown>>(
  prepared: PreparedStatement<T>,
  query: Sql<T>,
  changed: Set<string>,
  emit: () => void
): PreparedStatement<T> {
  return {
    query: (params) => prepared.query(params),
    run: async (params) => {
      const result = await prepared.run(params);
      recordChange(changed, query);
      emit();
      return result;
    },
  };
}

function transactionClient(db: SqlClient, changed: Set<string>): SqlClient {
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => Promise.resolve(),
    query: async (query) => {
      const result = await db.query(query);
      recordChange(changed, query);
      return result;
    },
    run: async (query) => {
      const result = await db.run(query);
      if (result.changes !== 0) recordChange(changed, query);
      return result;
    },
    prepare: (query) =>
      trackedPrepared(db.prepare(query), query, changed, () => undefined),
    transaction: async (fn) => fn(client),
  };
  if (db.runBatch !== undefined) {
    const dbRunBatch = db.runBatch.bind(db);
    client.runBatch = async (statements) => {
      await dbRunBatch(statements);
      for (const statement of statements) recordChange(changed, statement);
    };
  }
  copyPipelinedCommit(db, client);
  return client;
}

export function createTableChangeSqlClient(
  db: SqlClient,
  bus: TableChangeBus
): SqlClient {
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: async (query) => {
      const result = await db.query(query);
      const table = changedTable(query.sql);
      if (table !== null) bus.emit([table]);
      return result;
    },
    run: async (query) => {
      const result = await db.run(query);
      const table = changedTable(query.sql);
      if (table !== null) bus.emit([table]);
      return result;
    },
    prepare: (query) => {
      const changed = new Set<string>();
      return trackedPrepared(db.prepare(query), query, changed, () => {
        bus.emit([...changed]);
        changed.clear();
      });
    },
    transaction: async (fn, mode?: SqlTransactionMode) => {
      const changed = new Set<string>();
      const result = await db.transaction(async (tx) => {
        const wrapped = transactionClient(tx, changed);
        bindTxToDb(wrapped, client);
        return fn(wrapped);
      }, mode);
      bus.emit([...changed]);
      return result;
    },
  };
  const projector = queryProjector(db);
  if (projector !== undefined) attachQueryProjector(client, projector);
  const prepareProgram = transactionProgramPreparers.get(db);
  if (prepareProgram !== undefined)
    transactionProgramPreparers.set(client, prepareProgram);
  bindTxToDb(client, db);
  return client;
}

export function relayExternalDbChanges(args: {
  readonly subscribe: ((listener: () => void) => () => void) | undefined;
  readonly bus: TableChangeBus;
  readonly tables: readonly string[];
  readonly onChange?: () => void;
}): (() => void) | null {
  if (args.subscribe === undefined) return null;
  return args.subscribe(() => {
    args.onChange?.();
    args.bus.emit(args.tables);
  });
}

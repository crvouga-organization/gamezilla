import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';

type RecordedCall =
  | {
      readonly kind: 'query';
      readonly sql: string;
      readonly values: readonly Value[];
    }
  | {
      readonly kind: 'run';
      readonly sql: string;
      readonly values: readonly Value[];
    };

export type RecordingSqlClient = SqlClient & {
  readonly calls: RecordedCall[];
  readonly runCalls: RecordedCall[];
  clear(): void;
};

export function createRecordingSqlClient(
  inner?: Partial<SqlClient>
): RecordingSqlClient {
  const calls: RecordedCall[] = [];
  const client: RecordingSqlClient = {
    calls,
    get runCalls() {
      return calls.filter((c) => c.kind === 'run');
    },
    clear() {
      calls.length = 0;
    },
    async connect() {
      await inner?.connect?.();
    },
    async disconnect() {
      await inner?.disconnect?.();
    },
    query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
      return new Promise<T[]>((resolve) => {
        calls.push({ kind: 'query', sql: query.sql, values: query.values });
        if (inner?.query) {
          resolve(inner.query(query));
          return;
        }
        resolve([]);
      });
    },
    run(query: Sql<unknown>): Promise<RunResult> {
      return new Promise<RunResult>((resolve) => {
        calls.push({ kind: 'run', sql: query.sql, values: query.values });
        if (inner?.run) {
          resolve(inner.run(query));
          return;
        }
        resolve({ changes: 0, lastInsertRowid: 0 });
      });
    },
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return new Promise<T>((resolve) => {
        if (inner?.transaction) {
          resolve(inner.transaction(fn));
          return;
        }
        resolve(fn(client));
      });
    },
    prepare<T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> {
      if (inner?.prepare) return inner.prepare(query);
      return {
        query: () => Promise.resolve([]),
        run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
      };
    },
  };
  return client;
}

export function createRecordingPostgresClient(
  dbScope: PostgresDbScope,
  inner?: Partial<SqlClient>
): PostgresSqlClient & RecordingSqlClient {
  const base = createRecordingSqlClient(inner);
  return Object.assign(base, { dbScope });
}

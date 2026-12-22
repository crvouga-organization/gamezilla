import { migrateHarnessPostgres } from '@libs/runtime-server-ts/migrate-harness-postgres';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  adaptEmulatesPostgresAsPool,
  SqlClientImplEmulatesPostgres,
} from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import { SqlClientImplPg } from '@pkgs/sql-client-postgres-shared-ts/impl-pg';
import type {
  PgTextQuery,
  Pool,
  PoolClient,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  createPostgresDbScope,
  quotePgIdent,
} from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type Database = SqlClientImplEmulatesPostgres['rawDb'];
export type Image = ReturnType<Database['snapshot']>;
export type Now = () => number;

const SCOPE = createPostgresDbScope('public');

export async function emptyProductDatabase(now: Now): Promise<Database> {
  const sqlClient = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    now: () => new Date(now()),
    dbScope: SCOPE,
  });
  await sqlClient.connect();
  await migrateHarnessPostgres({
    sqlClient,
    pool: adaptEmulatesPostgresAsPool(() => sqlClient.rawDb),
    now,
  });
  await sqlClient.run(sql`DROP EXTENSION IF EXISTS pg_stat_statements`);
  return sqlClient.rawDb;
}

export function copyOf(image: Image, now: Now): Database {
  return image.openWithClock(() => new Date(now()));
}

export type Row = Readonly<Record<string, unknown>>;
export type Table = ReadonlyMap<string, Row>;
export type Contents = ReadonlyMap<string, Table>;

const wholeTable = (table: string): string =>
  `SELECT * FROM ${quotePgIdent(table)}`;

export function rowsOf(database: Database, table: string): Table {
  const rows = database.query<Row>(wholeTable(table));
  return new Map(
    rows.map((row) => {
      const id = row['id'];
      assert.nonEmptyString(id, `${table} has a row without an id`);
      return [String(id), row];
    })
  );
}

export type Columns = ReadonlyMap<string, readonly string[]>;

export function columnsOf(database: Database): Columns {
  const { text } = sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' ORDER BY table_name, column_name`;
  const columns = database.query<{ table_name: string; column_name: string }>(
    text
  );
  return new Map(
    [...Map.groupBy(columns, ({ table_name }) => table_name)].map(
      ([table, named]) => [table, named.map(({ column_name }) => column_name)]
    )
  );
}

export function contentsOf(
  database: Database,
  tables: Iterable<string>
): Contents {
  return new Map([...tables].map((table) => [table, rowsOf(database, table)]));
}

export type Trace = { readonly place: string; readonly text: string };

export type Change = {
  readonly table: string;
  readonly id: string;
  readonly before: Row | null;
  readonly after: Row | null;
};

export function plain(value: unknown): string {
  if (typeof value === 'string') return value.toWellFormed();
  if (typeof value === 'bigint') return value.toString();
  return JSON.stringify(value) ?? '';
}

function isSame(one: Row, other: Row): boolean {
  return Object.keys(one).every(
    (column) =>
      one[column] === other[column] ||
      plain(one[column]) === plain(other[column])
  );
}

function changesIn(
  table: string,
  before: Table,
  after: Table
): readonly Change[] {
  const written = [...after].flatMap(([id, row]) => {
    const old = before.get(id) ?? null;
    return old !== null && isSame(old, row)
      ? []
      : [{ table, id, before: old, after: row }];
  });
  const removed = [...before]
    .filter(([id]) => !after.has(id))
    .map(([id, row]) => ({ table, id, before: row, after: null }));
  return [...written, ...removed];
}

const NO_ROWS: Table = new Map();

export function changesBetween(
  before: Contents,
  after: Contents
): readonly Change[] {
  return [...after].flatMap(([table, rows]) => {
    const earlier = before.get(table) ?? NO_ROWS;
    return earlier === rows ? [] : changesIn(table, earlier, rows);
  });
}

export type Trouble =
  | { readonly kind: 'none' }
  | { readonly kind: 'commit refused' }
  | { readonly kind: 'commit answer lost' }
  | { readonly kind: 'statement refused'; readonly at: number }
  | { readonly kind: 'worker stops'; readonly at: number };

export const NO_TROUBLE: Trouble = { kind: 'none' };

export type Connection = {
  readonly client: SqlClient;
  readonly stopped: Promise<void>;
  readonly struck: () => boolean;
};

type Line = {
  inTransaction: boolean;
  isCut: boolean;
  readonly end: () => void;
};
type State = {
  readonly trouble: Trouble;
  readonly lines: Set<Line>;
  readonly stop: () => void;
  statements: number;
  isStruck: boolean;
  isStopped: boolean;
};

const REFUSED_COMMIT = '40001';
const DEADLOCK = '40P01';
const { text: FAILS } = sql`SELECT 1 / 0`;
const { text: ROLLBACK } = sql`ROLLBACK`;

function refusal(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

async function abort(run: PgTextQuery): Promise<void> {
  const outcome = await Promise.allSettled([run(FAILS)]);
  assert.ok(
    outcome[0].status === 'rejected',
    'a failing statement aborts the transaction'
  );
}

function stopWorker(state: State): void {
  state.isStopped = true;
  state.isStruck = true;
  for (const line of state.lines) line.end();
  state.lines.clear();
  state.stop();
}

type Asked = readonly [PgTextQuery, string, unknown[] | undefined];

async function commit(
  state: State,
  line: Line,
  [run, text, values]: Asked
): ReturnType<PgTextQuery> {
  const { trouble } = state;
  if (trouble.kind === 'commit refused') {
    state.isStruck = true;
    await run(ROLLBACK);
    throw refusal(
      REFUSED_COMMIT,
      'could not serialize access due to read/write dependencies among transactions'
    );
  }
  const answer = await run(text, values);
  if (trouble.kind !== 'commit answer lost') return answer;
  state.isStruck = true;
  line.isCut = true;
  throw new Error('Connection terminated unexpectedly');
}

const isDue = ({ isStruck, statements, trouble }: State): boolean =>
  !isStruck && 'at' in trouble && statements >= trouble.at;

const ENDS_THE_TRANSACTION = /^(?:COMMIT|ROLLBACK(?! TO))/;
const TAKES_NO_LOCK = /^(?:BEGIN|COMMIT|RELEASE|ROLLBACK|SAVEPOINT)/;

async function troubled(
  state: State,
  line: Line,
  asked: Asked
): ReturnType<PgTextQuery> {
  const [run, text, values] = asked;
  if (line.isCut) throw new Error('Connection terminated unexpectedly');
  state.statements += 1;
  if (isDue(state)) {
    if (state.trouble.kind === 'worker stops') {
      stopWorker(state);
      return never();
    }
    if (line.inTransaction && !TAKES_NO_LOCK.test(text)) {
      state.isStruck = true;
      await abort(run);
      throw refusal(DEADLOCK, 'deadlock detected');
    }
  }
  return text === 'COMMIT' && !state.isStruck
    ? commit(state, line, asked)
    : run(text, values);
}

function lineOver(state: State, inner: PoolClient): PoolClient {
  const line: Line = {
    inTransaction: false,
    isCut: false,
    end: () => {
      if (line.inTransaction) void Promise.allSettled([inner.query(ROLLBACK)]);
      inner.release();
    },
  };
  state.lines.add(line);
  const run: PgTextQuery = (text, values) => inner.query(text, values);
  return {
    query: async (text, values) => {
      if (state.isStopped) return never();
      if (text.startsWith('BEGIN')) line.inTransaction = true;
      const answer = await troubled(state, line, [run, text, values]);
      if (ENDS_THE_TRANSACTION.test(text)) line.inTransaction = false;
      return answer;
    },
    release: (reason) => {
      state.lines.delete(line);
      if (!state.isStopped) inner.release(reason);
    },
  };
}

function poolOver(state: State, inner: Pool): Pool {
  const connect = async (): Promise<PoolClient> => {
    const client = await inner.connect();
    if (!state.isStopped) return lineOver(state, client);
    client.release();
    return never();
  };
  return {
    ...inner,
    connect: Object.assign(connect, {}),
    query: async (text, values) => {
      if (state.isStopped) return never();
      const line: Line = {
        inTransaction: false,
        isCut: false,
        end: () => undefined,
      };
      const run: PgTextQuery = (...asked) => inner.query(...asked);
      return troubled(state, line, [run, text, values]);
    },
  };
}

const NAMED_CONSTRAINT = /violates [a-z ]+ constraint "([^"]+)"/;

function withItsConstraint(error: unknown): never {
  if (error instanceof Error) {
    const [, constraint] = NAMED_CONSTRAINT.exec(error.message) ?? [];
    if (constraint !== undefined) Object.assign(error, { constraint });
  }
  throw error;
}

function answeringLikePostgres(pool: Pool): Pool {
  const connect = async (): Promise<PoolClient> => {
    const client = await pool.connect();
    return {
      query: (text, values) =>
        client.query(text, values).catch(withItsConstraint),
      release: (reason) => client.release(reason),
    };
  };
  return {
    ...pool,
    connect: Object.assign(connect, {}),
    query: (text, values) => pool.query(text, values).catch(withItsConstraint),
  };
}

export function connectionTo(
  database: Database,
  trouble: Trouble = NO_TROUBLE
): Connection {
  const stopping = Promise.withResolvers<void>();
  const state: State = {
    trouble,
    lines: new Set(),
    stop: stopping.resolve,
    statements: 0,
    isStruck: false,
    isStopped: false,
  };
  const inner = answeringLikePostgres(
    adaptEmulatesPostgresAsPool(() => database)
  );
  return {
    client: new SqlClientImplPg(
      trouble.kind === 'none' ? inner : poolOver(state, inner),
      SCOPE
    ),
    stopped: stopping.promise,
    struck: () => state.isStruck,
  };
}

export async function write(
  database: Database,
  statement: Sql<unknown>
): Promise<void> {
  await connectionTo(database).client.run(statement);
}

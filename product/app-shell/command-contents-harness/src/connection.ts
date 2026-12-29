import { assert } from '@platform/assert-shared/singleton';
import { adaptEmulatesPostgresAsPool } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { SqlClientImplPg } from '@platform/sql-client-postgres-shared/impl-pg';
import type {
  PgTextQuery,
  Pool,
  PoolClient,
} from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';

import type { Database } from './database';
import { scopeOf } from './database';

export type Trouble =
  | { readonly kind: 'none' }
  | { readonly kind: 'commit refused'; readonly at?: number }
  | { readonly kind: 'commit answer lost'; readonly at?: number }
  | { readonly kind: 'statement refused'; readonly at: number }
  | {
      readonly kind: 'worker stops';
      readonly at: number;
      readonly afterCommit?: boolean;
    };

export const NO_TROUBLE: Trouble = { kind: 'none' };

export type Connection = {
  readonly client: SqlClient;
  readonly stopped: Promise<void>;
  readonly struck: () => boolean;
  readonly retrying: () => void;
  readonly isStopped: () => boolean;
};

type Line = {
  inTransaction: boolean;
  isCut: boolean;
  readonly end: () => void;
};
export type Probe = {
  readonly recorder: FaultRecorder;
  readonly background: boolean;
  readonly retry?: { readonly armed: boolean; reached: boolean };
  readonly resending?: boolean;
};

type State = {
  readonly probe: Probe | undefined;
  readonly trouble: Trouble;
  readonly lines: Set<Line>;
  readonly stop: () => void;
  statements: number;
  isStruck: boolean;
  isStopped: boolean;
  retrying: boolean;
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
  const { trouble, statements } = state;
  const recorder =
    state.probe?.background || state.probe?.resending
      ? undefined
      : state.probe?.recorder;
  recorder?.visit(
    'nextCommitIsRefused',
    [statements],
    trouble.kind === 'commit refused',
    { phase: 'before-commit' }
  );
  if (trouble.kind === 'commit refused') {
    state.isStruck = true;
    await run(ROLLBACK);
    throw refusal(
      REFUSED_COMMIT,
      'could not serialize access due to read/write dependencies among transactions'
    );
  }
  const answer = await run(text, values);
  line.inTransaction = false;
  if ('command' in answer && answer.command === 'ROLLBACK') return answer;
  const stops = trouble.kind === 'worker stops' && trouble.afterCommit === true;
  recorder?.visit('nextWorkerStops', [statements, 'after-commit'], stops, {
    phase: 'after-commit',
  });
  if (stops) {
    stopWorker(state);
    return never();
  }
  recorder?.visit(
    'nextAnswerIsLost',
    [statements],
    trouble.kind === 'commit answer lost',
    { phase: 'before-ack' }
  );
  if (trouble.kind !== 'commit answer lost') return answer;
  state.isStruck = true;
  line.isCut = true;
  throw new Error('Connection terminated unexpectedly');
}

const isDue = ({ isStruck, statements, trouble }: State): boolean =>
  !isStruck &&
  ((trouble.kind === 'worker stops' && !trouble.afterCommit) ||
    trouble.kind === 'statement refused') &&
  statements >= trouble.at;

const ENDS_THE_TRANSACTION = /^(?:COMMIT|ROLLBACK(?! TO))/;
const TAKES_NO_LOCK = /^(?:BEGIN|COMMIT|RELEASE|ROLLBACK|SAVEPOINT)/;

function visitStatement(
  state: State,
  locks: boolean,
  inTransaction: boolean
): void {
  const { probe, statements, trouble } = state;
  if (probe === undefined || state.isStruck || probe.resending) return;
  const args = [statements];
  const { recorder } = probe;
  const stops = isDue(state) && trouble.kind === 'worker stops';
  if (probe.background) {
    recorder.visit('backgroundRoundStops', args, stops, {
      placement: 'replace',
      phase: 'recovery',
    });
    return;
  }
  recorder.visit(
    'nextWorkerStops',
    args,
    stops,
    inTransaction ? { phase: 'before-commit' } : 'before'
  );
  if (locks)
    recorder.visit(
      'nextStatementMeetsDeadlock',
      args,
      isDue(state) && trouble.kind === 'statement refused',
      { phase: 'before-commit' }
    );
}

function stopDuringRetry(state: State, text: string): boolean {
  const { probe } = state;
  const retry = probe?.retry;
  if (!probe || !retry || retry.reached) return false;
  if (!probe.resending && !(state.retrying && text.startsWith('BEGIN')))
    return false;
  retry.reached = true;
  probe.recorder.visit('nextWorkerStops', ['retry'], retry.armed, {
    phase: 'retry',
  });
  return retry.armed;
}

function reachesCommit(
  { isStruck, statements, trouble }: State,
  text: string
): boolean {
  return (
    text === 'COMMIT' &&
    !isStruck &&
    (!('at' in trouble) || statements >= trouble.at)
  );
}

async function troubled(
  state: State,
  line: Line,
  asked: Asked
): ReturnType<PgTextQuery> {
  const [run, text, values] = asked;
  if (line.isCut) throw new Error('Connection terminated unexpectedly');
  if (stopDuringRetry(state, text)) {
    stopWorker(state);
    return never();
  }
  state.statements += 1;
  const locks = line.inTransaction && !TAKES_NO_LOCK.test(text);
  visitStatement(state, locks, line.inTransaction);
  if (isDue(state)) {
    if (state.trouble.kind === 'worker stops') {
      stopWorker(state);
      return never();
    }
    if (locks) {
      state.isStruck = true;
      await abort(run);
      throw refusal(DEADLOCK, 'deadlock detected');
    }
  }
  return reachesCommit(state, text)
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
  trouble: Trouble = NO_TROUBLE,
  probe?: Probe
): Connection {
  const stopping = Promise.withResolvers<void>();
  const state: State = {
    trouble,
    probe,
    lines: new Set(),
    stop: stopping.resolve,
    statements: 0,
    isStruck: false,
    isStopped: false,
    retrying: false,
  };
  const inner = answeringLikePostgres(
    adaptEmulatesPostgresAsPool(() => database)
  );
  return {
    client: new SqlClientImplPg(
      trouble.kind === 'none' &&
        !probe?.recorder.active() &&
        !probe?.retry?.armed
        ? inner
        : poolOver(state, inner),
      scopeOf(database)
    ),
    stopped: stopping.promise,
    struck: () => state.isStruck,
    retrying: () => {
      state.retrying = state.isStruck;
    },
    isStopped: () => state.isStopped,
  };
}

export async function write(
  database: Database,
  statement: Sql<unknown>
): Promise<void> {
  await connectionTo(database).client.run(statement);
}

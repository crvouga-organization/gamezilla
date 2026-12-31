import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { never } from '@platform/device-model-harness/life';
import { adaptEmulatesPostgresAsPool } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { SqlClientImplPgClient } from '@platform/sql-client-postgres-shared/impl-pg-client';
import type {
  Client,
  PgTextQuery,
  Pool,
  PoolClient,
  QueryResult,
} from '@platform/sql-client-postgres-shared/pg-types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type {
  FaultPhase,
  FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Database } from './database';
import { scopeOf } from './database';

export type Trouble =
  | { readonly kind: 'none' }
  | { readonly kind: 'commit refused'; readonly at?: number }
  | { readonly kind: 'commit answer lost'; readonly at?: number }
  | { readonly kind: 'statement refused'; readonly at: number }
  | { readonly kind: 'statement takes too long'; readonly at: number }
  | {
      readonly kind: 'worker stops';
      readonly at: number;
      readonly afterCommit?: boolean;
    };

export const NO_TROUBLE: Trouble = { kind: 'none' };

export type Connections = {
  readonly open: () => SqlClient;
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
  readonly isQuestion?: boolean;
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
const TOOK_TOO_LONG = '57014';
const { text: FAILS } = sql`SELECT 1 / 0`;
const { text: ROLLBACK } = sql`ROLLBACK`;

function refusal(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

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

const SAVE_FAULTS = {
  'worker stops': 'nextWorkerStops',
  'commit refused': 'nextCommitIsRefused',
  'commit answer lost': 'nextAnswerIsLost',
  'statement refused': 'nextStatementMeetsDeadlock',
  'statement takes too long': 'nextStatementTakesTooLong',
} as const;
const ROUND_FAULTS: Readonly<Record<keyof typeof SAVE_FAULTS, string>> = {
  'worker stops': 'backgroundRoundStops',
  'commit refused': 'backgroundCommitIsRefused',
  'commit answer lost': 'backgroundAnswerIsLost',
  'statement refused': 'backgroundStatementMeetsDeadlock',
  'statement takes too long': 'backgroundStatementTakesTooLong',
};

function visitPlace(
  { probe, statements }: State,
  kind: keyof typeof SAVE_FAULTS,
  {
    fired,
    phase,
    isAfterCommit = false,
  }: {
    readonly fired: boolean;
    readonly phase?: FaultPhase | undefined;
    readonly isAfterCommit?: boolean;
  }
): void {
  if (probe === undefined || probe.resending) return;
  const args = isAfterCommit ? [statements, 'after-commit'] : [statements];
  if (probe.background)
    probe.recorder.visit(ROUND_FAULTS[kind], args, fired, {
      placement: 'replace',
      phase: 'recovery',
    });
  else probe.recorder.visit(SAVE_FAULTS[kind], args, fired, { phase });
}

async function commit(
  state: State,
  line: Line,
  [run, text, values]: Asked
): ReturnType<PgTextQuery> {
  const { trouble } = state;
  visitPlace(state, 'commit refused', {
    fired: trouble.kind === 'commit refused',
    phase: 'before-commit',
  });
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
  visitPlace(state, 'worker stops', {
    fired: stops,
    phase: 'after-commit',
    isAfterCommit: true,
  });
  if (stops) {
    stopWorker(state);
    return never();
  }
  visitPlace(state, 'commit answer lost', {
    fired: trouble.kind === 'commit answer lost',
    phase: 'before-ack',
  });
  if (trouble.kind !== 'commit answer lost') return answer;
  state.isStruck = true;
  line.isCut = true;
  throw new Error('Connection terminated unexpectedly');
}

const isDue = ({ isStruck, statements, trouble }: State): boolean =>
  !isStruck &&
  ((trouble.kind === 'worker stops' && !trouble.afterCommit) ||
    trouble.kind === 'statement refused' ||
    trouble.kind === 'statement takes too long') &&
  statements >= trouble.at;

const ENDS_THE_TRANSACTION = /^(?:COMMIT|ROLLBACK(?! TO))/;
const ONLY_STEERS = /^(?:BEGIN|COMMIT|RELEASE|ROLLBACK|SAVEPOINT)/;

const strikesNow = (state: State, kind: Trouble['kind']): boolean =>
  isDue(state) && state.trouble.kind === kind;

type StatementAt = {
  readonly inTransaction: boolean;
  readonly works: boolean;
};

function visitStatement(
  state: State,
  { inTransaction, works }: StatementAt
): void {
  const { probe, statements } = state;
  if (probe === undefined || state.isStruck || probe.resending) return;
  const stops = strikesNow(state, 'worker stops');
  const isLate = strikesNow(state, 'statement takes too long');
  if (probe.isQuestion) {
    const args = [statements];
    const { recorder } = probe;
    if (works)
      recorder.visit('nextQuestionTakesTooLong', args, isLate, 'before');
    recorder.visit('nextQuestionLosesItsServer', args, stops, 'before');
    return;
  }
  const phase = inTransaction ? 'before-commit' : undefined;
  visitPlace(state, 'worker stops', { fired: stops, phase });
  if (!works) return;
  visitPlace(state, 'statement takes too long', { fired: isLate, phase });
  if (inTransaction)
    visitPlace(state, 'statement refused', {
      fired: strikesNow(state, 'statement refused'),
      phase,
    });
}

async function giveUp(
  state: State,
  { inTransaction }: Line,
  run: PgTextQuery
): Promise<void> {
  const { kind } = state.trouble;
  const isDeadlock = kind === 'statement refused' && inTransaction;
  if (!isDeadlock && kind !== 'statement takes too long') return;
  state.isStruck = true;
  if (inTransaction) await abort(run);
  throw isDeadlock
    ? refusal(DEADLOCK, 'deadlock detected')
    : refusal(TOOK_TOO_LONG, 'canceling statement due to statement timeout');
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
  const { inTransaction } = line;
  const works = !ONLY_STEERS.test(text);
  visitStatement(state, { inTransaction, works });
  if (isDue(state)) {
    if (state.trouble.kind === 'worker stops') {
      stopWorker(state);
      return never();
    }
    if (works) await giveUp(state, line, run);
  }
  return reachesCommit(state, text)
    ? commit(state, line, asked)
    : run(text, values);
}

const TRIP_TURNS = 16;

async function travels(): Promise<void> {
  for (let turn = 0; turn < TRIP_TURNS; turn += 1) await Promise.resolve();
}

type Waiting = {
  readonly text: string;
  readonly values: unknown[] | undefined;
  readonly answered: PromiseWithResolvers<QueryResult>;
};

function inBursts(answer: PgTextQuery): PgTextQuery {
  const waiting: Waiting[] = [];
  const answerOneBurst = async (): Promise<void> => {
    if (waiting.length === 0) return;
    await travels();
    const burst = waiting.splice(0);
    const outcomes: PromiseSettledResult<QueryResult>[] = [];
    for (const { text, values } of burst)
      outcomes.push(...(await Promise.allSettled([answer(text, values)])));
    for (const [index, outcome] of outcomes.entries()) {
      const { answered } = present(burst[index], 'a statement that waits');
      if (outcome.status === 'fulfilled') answered.resolve(outcome.value);
      else answered.reject(outcome.reason);
    }
  };
  let earlier = Promise.resolve();
  return (text, values) => {
    const answered = Promise.withResolvers<QueryResult>();
    waiting.push({ text, values, answered });
    earlier = earlier.then(answerOneBurst);
    return answered.promise;
  };
}

type Session = { lease: PoolClient | null };

function sessionOver(state: State, pool: Pool): Client {
  const session: Session = { lease: null };
  const letGo = (): void => {
    session.lease?.release();
    session.lease = null;
  };
  const run: PgTextQuery = (text, values) =>
    (session.lease ?? pool).query(text, values);
  const line: Line = {
    inTransaction: false,
    isCut: false,
    end: () => {
      if (line.inTransaction) void Promise.allSettled([run(ROLLBACK)]);
      letGo();
    },
  };
  state.lines.add(line);
  const begin = async (): Promise<void> => {
    session.lease ??= await pool.connect();
    line.inTransaction = true;
  };
  const answer: PgTextQuery = async (text, values) => {
    if (text.startsWith('BEGIN') && !line.isCut) await begin();
    if (state.isStopped) {
      line.end();
      return never();
    }
    try {
      return await troubled(state, line, [run, text, values]);
    } finally {
      if (ENDS_THE_TRANSACTION.test(text)) {
        line.inTransaction = false;
        letGo();
      }
    }
  };
  return {
    pipeline: true,
    query: inBursts(answer),
    connect: () => Promise.resolve(),
    end: () => {
      state.lines.delete(line);
      letGo();
      return Promise.resolve();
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

export function connectionsTo(
  database: Database,
  trouble: Trouble = NO_TROUBLE,
  probe?: Probe
): Connections {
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
  const pool = answeringLikePostgres(
    adaptEmulatesPostgresAsPool(() => database)
  );
  return {
    open: () =>
      new SqlClientImplPgClient(sessionOver(state, pool), scopeOf(database)),
    stopped: stopping.promise,
    struck: () => state.isStruck,
    retrying: () => {
      state.retrying = state.isStruck;
    },
    isStopped: () => state.isStopped,
  };
}

export const connectionTo = (database: Database): SqlClient =>
  connectionsTo(database).open();

export async function write(
  database: Database,
  statement: Sql<unknown>
): Promise<void> {
  await connectionTo(database).run(statement);
}

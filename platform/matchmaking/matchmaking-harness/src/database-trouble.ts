import { interceptSql } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import {
  createFaultRecorder,
  type FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import fc from 'fast-check';
import type { MatchmakingWorld } from './matchmaking-world';

class DatabaseTrouble extends Error {}

type Trouble = {
  readonly kind: 'statement-fails' | 'answer-is-lost';
  readonly at: number;
  readonly round: number;
};

export function onlyTheAnswerWasLost(error: unknown): boolean {
  return error instanceof DatabaseTrouble && error.cause === 'answer-is-lost';
}

type Attempt<T> =
  | { readonly answered: true; readonly answer: T }
  | { readonly answered: false };

export type TroubledDatabase = {
  readonly watchFaults: () => () => FaultSites;
  readonly open: (inner: SqlClient) => SqlClient;
  readonly expect: (trouble: Trouble) => void;
  readonly isExpected: () => boolean;
  readonly calm: () => void;
  readonly attempt: <T>(request: () => Promise<T>) => Promise<Attempt<T>>;
  readonly persist: <T>(request: () => Promise<T>) => Promise<T>;
};

function databaseProbes() {
  const recorder = createFaultRecorder();
  let pending: Trouble | null = null;
  let active = 0;
  let round = 0;
  let statements = 0;
  let commits = 0;
  function visit(kind: Trouble['kind'], at: number) {
    if (active === 0) return;
    const failed =
      pending?.kind === kind && pending.round === round && pending.at === at;
    const statement = kind === 'statement-fails';
    recorder.visit(
      statement ? 'statementFails' : 'answerIsLost',
      [at, round],
      failed,
      statement ? 'before' : { phase: 'before-ack' }
    );
    if (!failed) return;
    pending = null;
    const message = statement
      ? `the database refused statement ${String(at)}`
      : 'the connection was lost after the commit';
    throw new DatabaseTrouble(message, { cause: kind });
  }
  return {
    open: (inner: SqlClient) =>
      interceptSql(
        inner,
        async (batch, run) => {
          for (const _statement of batch)
            visit('statement-fails', ++statements);
          return run();
        },
        () => visit('answer-is-lost', ++commits)
      ),
    watchFaults: () => {
      if (pending === null) round = 0;
      return recorder.watch('statementFails', 'answerIsLost');
    },
    expect: (trouble: Trouble) => {
      round = 0;
      pending = trouble;
    },
    isExpected: () => pending !== null,
    calm: () => {
      pending = null;
    },
    enter: () => {
      if (active++ > 0) return;
      round++;
      statements = 0;
      commits = 0;
    },
    leave: () => {
      if (--active === 0 && pending?.round === round) pending = null;
    },
  };
}

export function createTroubledDatabase(): TroubledDatabase {
  const { enter, leave, ...probes } = databaseProbes();
  const attempt = async <T>(request: () => Promise<T>): Promise<Attempt<T>> => {
    enter();
    try {
      return { answered: true, answer: await request() };
    } catch (error) {
      if (!(error instanceof DatabaseTrouble)) throw error;
      return { answered: false };
    } finally {
      leave();
    }
  };
  return {
    ...probes,
    attempt,
    persist: async (request) => {
      const first = await attempt(request);
      return first.answered ? first.answer : request();
    },
  };
}

const RANDOM_STATEMENTS = 12;

export const statementFails = defineAction<MatchmakingWorld, [number, number?]>(
  {
    name: 'statementFails',
    enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
    sample: () => gen(fc.tuple(fc.integer({ min: 1, max: RANDOM_STATEMENTS }))),
    act: ({ database }, at, round = 1) => {
      database.expect({ kind: 'statement-fails', at, round });
    },
  }
);

export const answerIsLost = defineAction<MatchmakingWorld, [number?, number?]>({
  name: 'answerIsLost',
  enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
  act: ({ database }, at = 1, round = 1) => {
    database.expect({ kind: 'answer-is-lost', at, round });
  },
});

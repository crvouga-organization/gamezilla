import type {
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

export class DatabaseTrouble extends Error {}

export type Trouble =
  | { readonly kind: 'statement-fails'; readonly at: number }
  | { readonly kind: 'answer-is-lost' };

export function onlyTheAnswerWasLost(error: unknown): boolean {
  return error instanceof DatabaseTrouble && error.cause === 'answer-is-lost';
}

type Watcher = {
  readonly statement: () => void;
  readonly committed: () => void;
};

function watchedStatements(
  inner: SqlClient,
  { statement }: Watcher
): SqlClient {
  const batch = inner.runBatch?.bind(inner);
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: async <T extends Record<string, unknown>>(
      query: Sql<T>
    ): Promise<T[]> => {
      statement();
      return inner.query(query);
    },
    run: async (query: Sql<unknown>): Promise<RunResult> => {
      statement();
      return inner.run(query);
    },
    ...(batch === undefined
      ? {}
      : {
          runBatch: async (statements: readonly Sql<unknown>[]) => {
            statement();
            await batch(statements);
          },
        }),
    transaction: (work, mode) => inner.transaction(work, mode),
  };
}

function watched(inner: SqlClient, watcher: Watcher): SqlClient {
  return {
    ...watchedStatements(inner, watcher),
    transaction: async <T>(
      work: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ): Promise<T> => {
      const result = await inner.transaction(
        (tx) => work(watchedStatements(tx, watcher)),
        mode
      );
      watcher.committed();
      return result;
    },
  };
}

type Attempt<T> =
  | { readonly answered: true; readonly answer: T }
  | { readonly answered: false };

export type TroubledDatabase = {
  readonly open: (inner: SqlClient) => SqlClient;
  readonly expect: (trouble: Trouble) => void;
  readonly isExpected: () => boolean;
  readonly calm: () => void;
  readonly attempt: <T>(request: () => Promise<T>) => Promise<Attempt<T>>;
  readonly persist: <T>(request: () => Promise<T>) => Promise<T>;
};

export function createTroubledDatabase(): TroubledDatabase {
  const state: { next: Trouble | null; armed: Trouble | null; seen: number } = {
    next: null,
    armed: null,
    seen: 0,
  };
  const strike = (what: string): never => {
    const cause = state.armed?.kind;
    state.armed = null;
    throw new DatabaseTrouble(what, { cause });
  };
  const watcher: Watcher = {
    statement: () => {
      if (state.armed?.kind !== 'statement-fails') return;
      state.seen += 1;
      if (state.seen === state.armed.at)
        strike(`the database refused statement ${String(state.seen)}`);
    },
    committed: () => {
      if (state.armed?.kind === 'answer-is-lost')
        strike('the connection was lost after the commit');
    },
  };
  const attempt = async <T>(request: () => Promise<T>): Promise<Attempt<T>> => {
    if (state.next !== null) {
      state.armed = state.next;
      state.next = null;
      state.seen = 0;
    }
    try {
      return { answered: true, answer: await request() };
    } catch (error) {
      if (!(error instanceof DatabaseTrouble)) throw error;
      return { answered: false };
    } finally {
      state.armed = null;
    }
  };
  return {
    open: (inner) => watched(inner, watcher),
    expect: (trouble) => {
      state.next = trouble;
    },
    isExpected: () => state.next !== null,
    calm: () => {
      state.next = null;
      state.armed = null;
    },
    attempt,
    persist: async (request) => {
      const first = await attempt(request);
      return first.answered ? first.answer : request();
    },
  };
}

import { AsyncLocalStorage } from 'node:async_hooks';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { Turnstile } from './turnstile';

export type Serve = (url: string, init?: RequestInit) => Promise<Response>;

export type ServerTrouble = {
  readonly watch: (sql: SqlClient) => SqlClient;
  readonly over: (serve: Serve) => Serve;
  readonly during: <T>(work: () => Promise<T>) => Promise<T>;
  readonly stopAt: (statement: number) => void;
  readonly calm: () => void;
  readonly isExpected: () => boolean;
};

class ServerStopped extends Error {
  getResponse(): Response {
    return new Response(null, { status: 500 });
  }
}

function counted(inner: SqlClient, statement: () => void): SqlClient {
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: async <T extends Record<string, unknown>>(query: Sql<T>) => {
      statement();
      return await inner.query(query);
    },
    run: async (query) => {
      statement();
      return await inner.run(query);
    },
    transaction: (work, mode) => inner.transaction(work, mode),
  };
}

function watched(
  sql: SqlClient,
  {
    pause,
    statement,
  }: {
    readonly pause: () => Promise<void>;
    readonly statement: () => void;
  }
): SqlClient {
  const direct = counted(sql, statement);
  return {
    ...direct,
    query: async <T extends Record<string, unknown>>(query: Sql<T>) => {
      await pause();
      return await direct.query(query);
    },
    run: async (query) => {
      await pause();
      return await direct.run(query);
    },
    transaction: async <T>(
      work: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ): Promise<T> => {
      await pause();
      return await sql.transaction((tx) => work(counted(tx, statement)), mode);
    },
  };
}

export function createServerTrouble(args: {
  readonly turnstile: Turnstile;
  readonly struck: () => void;
  readonly restart: () => Promise<void>;
}): ServerTrouble {
  const { turnstile } = args;
  const state: { at: number | null; seen: number } = { at: null, seen: 0 };
  const calls = new AsyncLocalStorage<{ stopped: boolean }>();
  const statement = (): void => {
    const call = calls.getStore();
    if (call?.stopped === true)
      throw new ServerStopped('the server has stopped');
    if (state.at === null) return;
    state.seen += 1;
    if (state.seen !== state.at) return;
    state.at = null;
    if (call !== undefined) call.stopped = true;
    args.struck();
    throw new ServerStopped('the server stopped');
  };
  const during = async <T>(work: () => Promise<T>): Promise<T> => {
    const call = { stopped: false };
    const settled = await calls.run(call, () => Promise.allSettled([work()]));
    if (call.stopped) {
      await args.restart();
      throw new TypeError('the server closed the connection');
    }
    const [outcome] = settled;
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  };
  return {
    watch: (sql) => watched(sql, { pause: turnstile.pause, statement }),
    over: (serve) => (url, init) => during(() => serve(url, init)),
    during,
    stopAt: (at) => {
      assert.positiveInteger(at, 'statements are counted from one');
      state.at = at;
      state.seen = 0;
    },
    calm: () => {
      state.at = null;
    },
    isExpected: () => state.at !== null,
  };
}

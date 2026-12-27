import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from './interface';
import {
  attachSnapshotCompanion,
  copyPipelinedCommit,
  getSnapshotCompanion,
} from './interface';

type Statement = { readonly sql: string };
type StatementGate = <T>(
  statements: readonly Statement[],
  run: () => Promise<T>,
  operation: 'query' | 'run' | 'connect' | 'transaction'
) => Promise<T>;

class InterceptedSqlClient implements SqlClient {
  readonly connect: SqlClient['connect'];
  readonly disconnect: SqlClient['disconnect'];
  readonly query: SqlClient['query'];
  readonly run: SqlClient['run'];
  readonly prepare: SqlClient['prepare'];
  readonly transaction: SqlClient['transaction'];
  runBatch?: NonNullable<SqlClient['runBatch']>;

  constructor(inner: SqlClient, gate: StatementGate, afterCommit?: () => void) {
    assert.ok(
      typeof gate === 'function',
      'SQL operations require a fault gate'
    );
    this.connect = () => gate([], () => inner.connect(), 'connect');
    this.disconnect = () => inner.disconnect();
    this.query = (query) => gate([query], () => inner.query(query), 'query');
    this.run = (query) => gate([query], () => inner.run(query), 'run');
    this.prepare = (query) => {
      const statement = inner.prepare(query);
      return {
        query: (params) =>
          gate([query], () => statement.query(params), 'query'),
        run: (params) => gate([query], () => statement.run(params), 'run'),
      };
    };
    this.transaction = (body, mode) =>
      gate(
        [],
        async () => {
          const result = await inner.transaction(
            (tx) => body(new InterceptedSqlClient(tx, gate)),
            mode
          );
          afterCommit?.();
          return result;
        },
        'transaction'
      );
    const batch = inner.runBatch?.bind(inner);
    if (batch !== undefined)
      this.runBatch = (queries) => gate(queries, () => batch(queries), 'run');
    copyPipelinedCommit(inner, this);
    const read = getSnapshotCompanion(inner);
    if (read !== undefined)
      attachSnapshotCompanion(this, (query, companion) =>
        gate([query, companion], () => read(query, companion), 'query')
      );
  }
}

export function interceptSql(
  inner: SqlClient,
  gate: StatementGate,
  afterCommit?: () => void
): SqlClient {
  return new InterceptedSqlClient(inner, gate, afterCommit);
}

export type Fault =
  | { readonly kind: 'none' }
  | { readonly kind: 'fail'; readonly at: number }
  | { readonly kind: 'lose-connection'; readonly at: number }
  | { readonly kind: 'ambiguous-commit'; readonly at?: number };

export type FaultController = {
  arm(fault: Fault): void;
  readonly statements: readonly string[];
  readonly committed: boolean;
  readonly commits: number;
  readonly injected: boolean;
  isInjected(error: unknown): boolean;
  disarm(): void;
};

export function createFaultController(): FaultController & {
  readonly before: (sql: string) => void;
  readonly afterCommit: () => void;
} {
  let fault: Fault = { kind: 'none' };
  const statements: string[] = [];
  let commits = 0;
  let injected: Error | null = null;
  return {
    arm(next) {
      fault = next;
      statements.length = 0;
      commits = 0;
      injected = null;
    },
    disarm() {
      fault = { kind: 'none' };
    },
    get statements() {
      return statements;
    },
    get committed() {
      return commits > 0;
    },
    get commits() {
      return commits;
    },
    get injected() {
      return injected !== null;
    },
    isInjected(error) {
      return injected !== null && error === injected;
    },
    before(sql) {
      const count = statements.push(sql);
      if (
        (fault.kind === 'fail' || fault.kind === 'lose-connection') &&
        count === fault.at
      ) {
        injected = new Error(
          fault.kind === 'fail'
            ? `injected failure at statement ${String(count)}`
            : `connection terminated at statement ${String(count)}`
        );
        throw injected;
      }
    },
    afterCommit() {
      commits += 1;
      if (fault.kind === 'ambiguous-commit' && commits === (fault.at ?? 1)) {
        injected = new Error('connection lost after COMMIT was sent');
        throw injected;
      }
    },
  };
}

type Hooks = ReturnType<typeof createFaultController>;

export function faultyClient(inner: SqlClient, hooks: Hooks): SqlClient {
  return interceptSql(
    inner,
    async (statements, run) => {
      for (const statement of statements) hooks.before(statement.sql);
      return run();
    },
    hooks.afterCommit
  );
}

export type FaultInjectingSqlClient = {
  readonly client: SqlClient & {
    resetDatabase: () => Promise<void>;
    onChanged: (listener: () => void) => () => void;
  };
  readonly breakWith: (make: () => Error) => void;
  readonly failNextCallWith: (error: Error) => void;
  readonly hang: () => void;
  readonly notifyChanged: () => void;
  readonly calls: () => number;
  readonly disconnects: () => number;
  readonly resets: () => number;
};

type Mode =
  | { readonly kind: 'healthy' }
  | { readonly kind: 'broken'; readonly make: () => Error }
  | { readonly kind: 'hung' };

type FaultState = {
  mode: Mode;
  failNext: Error | null;
  calls: number;
  disconnects: number;
  resets: number;
  readonly listeners: Set<() => void>;
};

type Gate = <T>(run: () => Promise<T>) => Promise<T>;

function createGate(state: FaultState): Gate {
  return <T>(run: () => Promise<T>): Promise<T> => {
    state.calls += 1;
    if (state.failNext !== null) {
      const error = state.failNext;
      state.failNext = null;
      return Promise.reject(error);
    }
    if (state.mode.kind === 'broken') return Promise.reject(state.mode.make());
    if (state.mode.kind === 'hung') return new Promise<T>(() => undefined);
    return run();
  };
}

function createFaultClient(
  inner: SqlClient,
  state: FaultState,
  gate: Gate
): FaultInjectingSqlClient['client'] {
  const client = interceptSql(inner, (_, run) => gate(run));
  return Object.assign(client, {
    disconnect: () => {
      state.disconnects += 1;
      return inner.disconnect();
    },
    resetDatabase: () => {
      state.resets += 1;
      return gate(() => Promise.resolve());
    },
    onChanged: (listener: () => void) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
  });
}

export function createFaultInjectingSqlClient(
  inner: SqlClient
): FaultInjectingSqlClient {
  const state: FaultState = {
    mode: { kind: 'healthy' },
    failNext: null,
    calls: 0,
    disconnects: 0,
    resets: 0,
    listeners: new Set<() => void>(),
  };
  const gate = createGate(state);
  return {
    client: createFaultClient(inner, state, gate),
    breakWith: (make) => {
      state.mode = { kind: 'broken', make };
    },
    failNextCallWith: (error) => {
      state.failNext = error;
    },
    hang: () => {
      state.mode = { kind: 'hung' };
    },
    notifyChanged: () => {
      for (const listener of state.listeners) listener();
    },
    calls: () => state.calls,
    disconnects: () => state.disconnects,
    resets: () => state.resets,
  };
}

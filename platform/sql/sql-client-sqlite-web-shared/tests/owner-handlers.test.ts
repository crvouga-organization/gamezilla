import { expect, test } from 'bun:test';
import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/statements';
import type {
  ActiveTx,
  OwnerHandlerDeps,
} from '@platform/sql-client-sqlite-web-shared/owner-handlers';
import { handleOwnerRequest } from '@platform/sql-client-sqlite-web-shared/owner-handlers';
import { parseRowList } from '@platform/sql-client-sqlite-web-shared/row-list';
import { RPC_ERROR_TX_ABORTED } from '@platform/sql-client-sqlite-web-shared/rpc';

function mockTimers() {
  return {
    setTimeout: (fn: () => void, _ms: number) => {
      return { fn };
    },
    clearTimeout: (_id: unknown) => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  };
}

function createAsyncMutex() {
  let tail: Promise<unknown> = Promise.resolve();
  return function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const done = tail.then(fn, fn);
    tail = done.then(
      () => undefined,
      () => undefined
    );
    return done;
  };
}

function createStubClient(): SqlClient & {
  prepare: SqlClient['prepare'];
  readonly log: string[];
} {
  const log: string[] = [];
  const client: SqlClient & { prepare: SqlClient['prepare']; log: string[] } = {
    log,
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async <T extends Record<string, unknown>>(q: { sql: string }) => {
      log.push(`query:${q.sql}`);
      return parseRowList<T>([{ ok: 1 }]);
    },
    run: async (q) => {
      log.push(`run:${q.sql}`);
      return { changes: 1, lastInsertRowid: 1 };
    },
    prepare: <T extends Record<string, unknown>>(q: { sql: string }) => {
      log.push(`prepare:${q.sql}`);
      const stmt: PreparedStatement<T> = {
        query: async (params) => {
          log.push(`stmtQuery:${JSON.stringify(params ?? [])}`);
          return parseRowList<T>([{ v: 1 }]);
        },
        run: async (params) => {
          log.push(`stmtRun:${JSON.stringify(params ?? [])}`);
          return { changes: 1, lastInsertRowid: 2 };
        },
      };
      return stmt;
    },
    transaction: async (fn) => fn(client),
  };
  return client;
}

function createTxState() {
  let activeTx: ActiveTx | null = null;
  let txGate: Promise<void> | null = null;
  let foregroundTxWaiting = 0;
  let lastAbort: { readonly txId: string; readonly error: Error } | null = null;
  return {
    abort(error: Error) {
      if (activeTx === null) return;
      activeTx.rejectGate(error);
      activeTx = null;
      txGate = null;
    },
    deps: {
      abortActiveTx: async (error: Error) => {
        if (activeTx === null) return;
        lastAbort = { txId: activeTx.txId, error };
        activeTx.rejectGate(error);
        activeTx = null;
        txGate = null;
      },
      getForegroundTxWaiting: () => foregroundTxWaiting,
      beginForegroundTxWait: () => {
        foregroundTxWaiting += 1;
      },
      endForegroundTxWait: () => {
        foregroundTxWaiting -= 1;
      },
      waitForForegroundTxIdle: async () => undefined,
      getAbortError: (txId: string) =>
        lastAbort?.txId === txId ? lastAbort.error : null,
      waitForHeldOrigin: async () => undefined,
      releaseHeldOrigin: () => undefined,
      getActiveTx: () => activeTx,
      setActiveTx: (next: ActiveTx | null) => {
        activeTx = next;
      },
      getTxGate: () => txGate,
      setTxGate: (gate: Promise<void> | null) => {
        txGate = gate;
      },
    },
  };
}

function createDeps(
  overrides?: Partial<OwnerHandlerDeps> & { resetCalls?: string[] }
): OwnerHandlerDeps {
  const timers = mockTimers();
  const runExclusive = createAsyncMutex();
  const client = createStubClient();
  const stmts = new Map<string, PreparedStatement<Record<string, unknown>>>();
  let stmtN = 0;
  let txN = 0;
  const tx = createTxState();
  const resetCalls = overrides?.resetCalls ?? [];

  const deps: OwnerHandlerDeps = {
    timers,
    runExclusive,
    ensureOpen: async () => client,
    emitChanged: () => undefined,
    stmts,
    nextStmtId: () => `stmt_${++stmtN}`,
    nextTxId: () => `tx_${++txN}`,
    touchTxIdle: (tx) => {
      if (tx.idleTimerId !== null) timers.clearTimeout(tx.idleTimerId);
      tx.idleTimerId = timers.setTimeout(() => undefined, 10_000);
    },
    createBypassClient: (owner) => owner,
    resetDatabase: async () => {
      resetCalls.push('reset');
      tx.abort(new Error('aborted by reset'));
    },
    exportBytes: async () => new Uint8Array([1, 2, 3]),
    importBytes: async () => undefined,
    ...tx.deps,
    ...overrides,
  };
  return deps;
}

test('handleOwnerRequest: query and run succeed', async () => {
  const deps = createDeps();
  const q = await handleOwnerRequest(deps, {
    id: '1',
    dbName: 'db',
    op: 'query',
    payload: { sql: 'SELECT 1', values: [] },
  });
  expect(q).toEqual({ id: '1', ok: true, result: [{ ok: 1 }] });
  const r = await handleOwnerRequest(deps, {
    id: '2',
    dbName: 'db',
    op: 'run',
    payload: { sql: 'INSERT INTO t DEFAULT VALUES', values: [] },
  });
  expect(r.ok).toBe(true);
});

test('handleOwnerRequest: begin → txQuery/txRun → commit', async () => {
  const deps = createDeps();
  const begin = await handleOwnerRequest(deps, {
    id: 'b',
    dbName: 'db',
    op: 'beginTx',
    payload: {},
  });
  expect(begin).toMatchObject({ ok: true, result: { txId: 'tx_1' } });
  const txId = 'tx_1';

  const q = await handleOwnerRequest(deps, {
    id: 'q',
    dbName: 'db',
    op: 'txQuery',
    payload: { txId, sql: { sql: 'SELECT 1', values: [] } },
  });
  expect(q.ok).toBe(true);

  const run = await handleOwnerRequest(deps, {
    id: 'r',
    dbName: 'db',
    op: 'txRun',
    payload: {
      txId,
      sql: { sql: 'UPDATE t SET x = 1', values: [] },
    },
  });
  expect(run.ok).toBe(true);

  const commit = await handleOwnerRequest(deps, {
    id: 'c',
    dbName: 'db',
    op: 'commitTx',
    payload: { txId },
  });
  expect(commit).toEqual({ id: 'c', ok: true, result: null });
  expect(deps.getActiveTx()).toBeNull();
});

test('handleOwnerRequest: rollback clears active tx', async () => {
  const deps = createDeps();
  const begin = await handleOwnerRequest(deps, {
    id: 'b',
    dbName: 'db',
    op: 'beginTx',
    payload: {},
  });
  expect(begin).toMatchObject({ ok: true, result: { txId: 'tx_1' } });
  const txId = 'tx_1';
  const rollback = await handleOwnerRequest(deps, {
    id: 'rb',
    dbName: 'db',
    op: 'rollbackTx',
    payload: { txId },
  });
  expect(rollback.ok).toBe(true);
  expect(deps.getActiveTx()).toBeNull();
});

test('a transaction that is being saved cannot be ended again, and the next one stays open', async () => {
  const saving = Promise.withResolvers<void>();
  const client = createStubClient();
  const deps = createDeps({
    ensureOpen: async () => ({
      ...client,
      run: async (q) => {
        if (q.sql === 'COMMIT') await saving.promise;
        return client.run(q);
      },
    }),
  });
  const ask = (
    id: string,
    op: 'beginTx' | 'commitTx' | 'rollbackTx',
    txId = ''
  ) =>
    handleOwnerRequest(deps, {
      id,
      dbName: 'db',
      op,
      payload: op === 'beginTx' ? {} : { txId },
    });
  await ask('first', 'beginTx');
  const saved = ask('save', 'commitTx', 'tx_1');
  const undone = ask('undo', 'rollbackTx', 'tx_1');
  const next = ask('next', 'beginTx');
  saving.resolve();

  expect(await undone).toMatchObject({
    ok: false,
    error: { code: RPC_ERROR_TX_ABORTED },
  });
  expect(await saved).toMatchObject({ ok: true });
  expect(await next).toMatchObject({ ok: true, result: { txId: 'tx_2' } });
  expect(client.log).not.toContain('run:ROLLBACK');
  expect(await ask('end', 'commitTx', 'tx_2')).toMatchObject({ ok: true });
});

test('handleOwnerRequest: stale txId returns E_TX_ABORTED', async () => {
  const deps = createDeps();
  const res = await handleOwnerRequest(deps, {
    id: 'q',
    dbName: 'db',
    op: 'txQuery',
    payload: {
      txId: 'missing',
      sql: { sql: 'SELECT 1', values: [] },
    },
  });
  expect(res.ok).toBe(false);
  if (res.ok) return;
  expect(res.error.code).toBe(RPC_ERROR_TX_ABORTED);
});

test('handleOwnerRequest: prepare / stmtQuery / stmtRun / finalize', async () => {
  const deps = createDeps();
  const prep = await handleOwnerRequest(deps, {
    id: 'p',
    dbName: 'db',
    op: 'prepare',
    payload: { sql: 'SELECT 1', values: [] },
  });
  expect(prep).toMatchObject({ ok: true, result: { stmtId: 'stmt_1' } });
  const stmtId = 'stmt_1';

  const sq = await handleOwnerRequest(deps, {
    id: 'sq',
    dbName: 'db',
    op: 'stmtQuery',
    payload: { stmtId, params: [] },
  });
  expect(sq.ok).toBe(true);

  const sr = await handleOwnerRequest(deps, {
    id: 'sr',
    dbName: 'db',
    op: 'stmtRun',
    payload: { stmtId, params: [] },
  });
  expect(sr).toMatchObject({ ok: true, result: { changes: 1 } });

  const fin = await handleOwnerRequest(deps, {
    id: 'f',
    dbName: 'db',
    op: 'finalize',
    payload: { stmtId },
  });
  expect(fin).toEqual({ id: 'f', ok: true, result: null });
  expect(deps.stmts.has(stmtId)).toBe(false);
});

test('handleOwnerRequest: thrown errors serialize to ok:false', async () => {
  const deps = createDeps({
    ensureOpen: async () => {
      throw new Error('boom');
    },
  });
  const res = await handleOwnerRequest(deps, {
    id: '1',
    dbName: 'db',
    op: 'query',
    payload: { sql: 'SELECT 1', values: [] },
  });
  expect(res.ok).toBe(false);
  if (res.ok) return;
  expect(res.error.message).toBe('boom');
});

test('handleOwnerRequest: resetDatabase invokes deps and clears active tx', async () => {
  const resetCalls: string[] = [];
  const deps = createDeps({ resetCalls });
  const begin = await handleOwnerRequest(deps, {
    id: 'b',
    dbName: 'db',
    op: 'beginTx',
    payload: {},
  });
  expect(begin.ok).toBe(true);
  const res = await handleOwnerRequest(deps, {
    id: 'r',
    dbName: 'db',
    op: 'resetDatabase',
    payload: {},
  });
  expect(res).toEqual({ id: 'r', ok: true, result: null });
  expect(resetCalls).toEqual(['reset']);
  expect(deps.getActiveTx()).toBeNull();
});

test('a different origin cannot dispatch a program against another tab’s transaction', async () => {
  const db = createStubClient();
  let calls = 0;
  transactionPrograms.set(db, async () => ({ calls: ++calls }));
  const deps = createDeps({ ensureOpen: async () => db });
  const request = { dbName: 'db', origin: 'owner' };
  const txId = 'tx_1';
  const payload = { txId, program: { module: 'program-test.js', input: {} } };
  await handleOwnerRequest(deps, {
    ...request,
    id: 'b',
    op: 'beginTx',
    payload: {},
  });
  expect(
    (
      await handleOwnerRequest(deps, {
        ...request,
        id: 'other',
        op: 'txProgram',
        origin: 'other',
        payload,
      })
    ).ok
  ).toBe(false);
  expect(
    (
      await handleOwnerRequest(deps, {
        ...request,
        id: 'ok',
        op: 'txProgram',
        payload,
      })
    ).ok
  ).toBe(true);
  await handleOwnerRequest(deps, {
    ...request,
    id: 'c',
    op: 'commitTx',
    payload: { txId },
  });
  expect(calls).toBe(1);
});

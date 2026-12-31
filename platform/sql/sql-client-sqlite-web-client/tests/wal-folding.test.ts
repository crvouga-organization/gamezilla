import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OpfsSahPool } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { OpfsSahPoolBackend } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { sqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import { createSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import {
  createWalFolding,
  WAL_QUIET_MS,
} from '@platform/sql-client-sqlite-web-shared/wal-folding';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const sqlite = await sqlite3InitModule();
const WAITING_FRAMES = 'PRAGMA wal_checkpoint(NOOP)';

async function openHost(file: string) {
  const { clock, timers } = createHarnessClock();
  const statements: string[] = [];
  const pool: OpfsSahPool = {
    openDb: () => {
      const db = new sqlite.oo1.DB(file, 'c');
      const prepare = db.prepare.bind(db);
      return Object.assign(db, {
        prepare: (text: string) => {
          statements.push(text);
          return prepare(text);
        },
      });
    },
    pauseVfs: () => undefined,
    unpauseVfs: () => Promise.resolve(),
    importDb: () => Promise.resolve(0),
    wipeFiles: () => Promise.resolve(),
  };
  const host = createSqliteWorkerHost(
    new OpfsSahPoolBackend(sqlite, timers, () => Promise.resolve(pool), null)
  );
  const ask = async (
    op: 'run' | 'query',
    text: string
  ): Promise<readonly Record<string, unknown>[]> => {
    const answer = await host.handle(
      sqliteWorkerRequest(op, op, { sql: text, values: [] })
    );
    if (!answer.ok) throw new Error(answer.error.message);
    return Array.isArray(answer.result) ? answer.result : [];
  };
  await host.handle(sqliteWorkerRequest('open', 'open', { dbName: 'app' }));
  await ask('run', 'CREATE TABLE moves (id INTEGER PRIMARY KEY)');
  return {
    clock,
    host,
    ask,
    folds: () => statements.filter((text) => text.includes('TRUNCATE')).length,
    save: async (rows: number) => {
      for (let row = 0; row < rows; row += 1)
        await ask('run', 'INSERT INTO moves DEFAULT VALUES');
    },
    rows: async () => (await ask('query', 'SELECT id FROM moves')).length,
    frames: async () => (await ask('query', WAITING_FRAMES))[0]?.['log'],
    quiet: async (ms: number) => {
      clock.advance(ms);
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    },
  };
}

// regression: every-launch-read-the-whole-write-ahead-log
test('a quiet database folds its log, so the next open has nothing to read back', async () => {
  const { ask, save, rows, frames, quiet, folds, host } =
    await openHost('/fold-quiet.db');
  await save(40);
  await quiet(WAL_QUIET_MS - 1);
  expect(folds()).toBe(0);
  await save(1);
  await quiet(WAL_QUIET_MS - 1);
  expect(folds()).toBe(0);
  await quiet(1);
  expect(folds()).toBe(1);
  expect(await frames()).toBe(0);
  expect(await rows()).toBe(41);
  await quiet(WAL_QUIET_MS);
  expect(folds()).toBe(1);
  expect(await ask('query', 'PRAGMA integrity_check')).toEqual([
    { integrity_check: 'ok' },
  ]);
  await host.dispose();
});

test('a short log is left alone', async () => {
  const { save, quiet, folds, host } = await openHost('/fold-short.db');
  await save(3);
  await quiet(WAL_QUIET_MS);
  expect(folds()).toBe(0);
  await host.dispose();
});

test('an open transaction is never folded into, and its work can still be undone', async () => {
  const { ask, save, rows, quiet, folds, host } = await openHost(
    '/fold-transaction.db'
  );
  await save(40);
  await ask('run', 'BEGIN');
  await save(5);
  await quiet(WAL_QUIET_MS * 2);
  expect(folds()).toBe(0);
  await ask('run', 'ROLLBACK');
  await quiet(WAL_QUIET_MS);
  expect(folds()).toBe(1);
  expect(await rows()).toBe(40);
  await host.dispose();
});

test('a database that was closed or handed over is never touched again', async () => {
  for (const close of ['request', 'dispose']) {
    const { clock, save, quiet, folds, host } = await openHost(
      `/fold-closed-${close}.db`
    );
    await save(40);
    if (close === 'dispose') await host.dispose();
    else await host.handle(sqliteWorkerRequest('close', 'close', {}));
    expect(clock.pendingOneShotCount()).toBe(0);
    await quiet(WAL_QUIET_MS * 2);
    expect(folds()).toBe(0);
  }
});

test('a fold that fails leaves the log for the next open and answers later requests', async () => {
  const { clock, timers } = createHarnessClock();
  const folding = createWalFolding(timers);
  const asked: string[] = [];
  const db = {
    query: async <T extends Record<string, unknown>>(query: {
      readonly sql: string;
    }): Promise<T[]> => {
      asked.push(query.sql);
      throw new Error('disk I/O error');
    },
  };
  folding.workStarted();
  folding.workEnded(db);
  clock.advance(WAL_QUIET_MS);
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  expect(asked).toEqual([WAITING_FRAMES]);
  folding.workStarted();
  folding.workEnded(db);
  expect(clock.pendingOneShotCount()).toBe(1);
});

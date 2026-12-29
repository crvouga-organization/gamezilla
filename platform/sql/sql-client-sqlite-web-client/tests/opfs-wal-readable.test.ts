import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OpfsSahPool } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { OpfsSahPoolBackend } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { sql } from '@platform/sql-shared/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

async function openSaved(file: string, saved: string) {
  const sqlite = await sqlite3InitModule();
  const earlier = new sqlite.oo1.DB(file, 'c');
  earlier.exec(
    `${saved}; CREATE TABLE moves (id TEXT); INSERT INTO moves VALUES ('kept')`
  );
  earlier.close();
  const pool: OpfsSahPool = {
    openDb: () => new sqlite.oo1.DB(file, 'w'),
    pauseVfs: () => {},
    unpauseVfs: () => Promise.resolve(),
    importDb: () => Promise.resolve(0),
    wipeFiles: () => Promise.resolve(),
  };
  const backend = new OpfsSahPoolBackend(
    sqlite,
    createHarnessClock().timers,
    () => Promise.resolve(pool)
  );
  return (await backend.open('user_740c685e6cc0')).db;
}

test('a database left in write-ahead logging opens with its rows', async () => {
  const db = await openSaved(
    '/write-ahead-left.sqlite3',
    'PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL'
  );

  expect(await db.query(sql<{ id: string }>`SELECT id FROM moves`)).toEqual([
    { id: 'kept' },
  ]);
  await db.disconnect();
});

test('a saved database moves to write-ahead logging with its rows', async () => {
  const db = await openSaved(
    '/rollback-journal-left.sqlite3',
    'PRAGMA journal_mode=PERSIST'
  );

  expect(await db.query(sql<{ id: string }>`SELECT id FROM moves`)).toEqual([
    { id: 'kept' },
  ]);
  expect(
    await db.query(sql<{ journal_mode: string }>`PRAGMA journal_mode`)
  ).toEqual([{ journal_mode: 'wal' }]);
  await db.disconnect();
});

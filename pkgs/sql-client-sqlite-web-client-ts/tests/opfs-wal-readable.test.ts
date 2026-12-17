import { expect, test } from 'bun:test';
import type { OpfsSahPool } from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import { OpfsSahPoolBackend } from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import { sql } from '@pkgs/sql-root-shared-ts/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

test('a database left in write-ahead logging opens with its rows', async () => {
  const sqlite = await sqlite3InitModule();
  const file = '/write-ahead-left.sqlite3';
  const newer = new sqlite.oo1.DB(file, 'c');
  newer.exec(
    "PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; CREATE TABLE moves (id TEXT); INSERT INTO moves VALUES ('kept')"
  );
  newer.close();
  const pool: OpfsSahPool = {
    openDb: () => new sqlite.oo1.DB(file, 'w'),
    pauseVfs: () => {},
    unpauseVfs: () => Promise.resolve(),
    importDb: () => Promise.resolve(0),
    wipeFiles: () => Promise.resolve(),
  };
  const backend = new OpfsSahPoolBackend(sqlite, () => Promise.resolve(pool));

  const opened = await backend.open('user_740c685e6cc0');

  expect(
    await opened.db.query(sql<{ id: string }>`SELECT id FROM moves`)
  ).toEqual([{ id: 'kept' }]);
  await opened.db.disconnect();
});

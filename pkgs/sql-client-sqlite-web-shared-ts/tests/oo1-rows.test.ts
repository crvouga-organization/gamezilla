import { expect, test } from 'bun:test';
import {
  Oo1SqlClient,
  openMemoryDb,
} from '@pkgs/sql-client-sqlite-web-shared-ts/oo1-sql-client';
import sql from '@pkgs/sql-root-shared-ts/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

type Row = Record<string, unknown>;

async function openClient() {
  const sqlite3 = await sqlite3InitModule();
  const db = openMemoryDb(sqlite3);
  const client = new Oo1SqlClient({
    sqlite3,
    db,
    reopenFromBytes: async (bytes) => openMemoryDb(sqlite3, bytes),
  });
  return { client, db };
}

const AWKWARD_VALUES = [
  0,
  -1,
  2 ** 31,
  -(2 ** 31) - 1,
  Number.MAX_SAFE_INTEGER,
  Number.MIN_SAFE_INTEGER,
  2n ** 53n,
  -(2n ** 53n),
  2n ** 63n - 1n,
  -(2n ** 63n),
  1.5,
  -0.25,
  1e308,
  '',
  'plain',
  'Zoë’s ♟',
  '\u{1F600}'.repeat(300),
  'x'.repeat(100_000),
  '\uFEFFmarked',
  new Uint8Array([0, 1, 255]),
  new Uint8Array(0),
  null,
] as const;

test('every stored value reads back exactly as the library reads it', async () => {
  const { client, db } = await openClient();
  try {
    db.exec('CREATE TABLE odd (value, label TEXT)');
    for (const value of AWKWARD_VALUES)
      db.exec({ sql: 'INSERT INTO odd VALUES (?, ?)', bind: [value, 'row'] });
    const all = sql<Row>`SELECT value, label, typeof(value) AS kind FROM odd`;
    const expected = db.selectObjects(all.sql);
    expect(expected).toHaveLength(AWKWARD_VALUES.length);
    expect(await client.query(all)).toStrictEqual(expected);
  } finally {
    await client.disconnect();
  }
});

test('text keeps everything after a NUL character', async () => {
  const { client, db } = await openClient();
  try {
    db.exec('CREATE TABLE notes (body TEXT)');
    db.exec({ sql: 'INSERT INTO notes VALUES (?)', bind: ['before\0after'] });
    expect(await client.query(sql<Row>`SELECT body FROM notes`)).toEqual([
      { body: 'before\0after' },
    ]);
  } finally {
    await client.disconnect();
  }
});

test('a cached statement picks up columns added since it last ran', async () => {
  const { client, db } = await openClient();
  try {
    db.exec('CREATE TABLE items (id INTEGER)');
    db.exec('INSERT INTO items VALUES (1)');
    const all = sql<Row>`SELECT * FROM items`;
    expect(await client.query(all)).toEqual([{ id: 1 }]);
    db.exec("ALTER TABLE items ADD COLUMN title TEXT DEFAULT 'new'");
    expect(await client.query(all)).toEqual([{ id: 1, title: 'new' }]);
  } finally {
    await client.disconnect();
  }
});

test('a query with no matches returns no rows', async () => {
  const { client } = await openClient();
  try {
    expect(await client.query(sql<Row>`SELECT 1 AS one WHERE 0`)).toEqual([]);
  } finally {
    await client.disconnect();
  }
});

import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  applyMigrations,
  baselineMigrations,
  migrationStatus,
  readAppliedMigrations,
} from '@platform/db-migrations-server/apply';
import { loadMigrationDirectory } from '@platform/db-migrations-server/read-dir';
import { createAndWriteMigration } from '@platform/db-migrations-server/write';
import { removeTree } from '@platform/fs-server/remove-tree';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';

async function withDatabase<T>(
  fn: (dir: string, client: SqlClientImplBunSqlite) => Promise<T>
): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'db-migrations-'));
  const client = SqlClientImplBunSqlite.openMemory();
  try {
    return await fn(dir, client);
  } finally {
    await client.disconnect();
    removeTree(dir, { whenLocked: 'leave' });
  }
}

function seedTwo(dir: string): void {
  let now = Date.parse('2026-01-01T12:00:00Z');
  const tick = () => (now += 60_000);
  createAndWriteMigration(dir, {
    name: 'create_notes',
    engine: 'sqlite',
    statements: ['CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT)'],
    now: tick,
  });
  createAndWriteMigration(dir, {
    name: 'add_score',
    engine: 'sqlite',
    statements: ['ALTER TABLE notes ADD COLUMN score INTEGER'],
    now: tick,
  });
}

describe('applyMigrations against real SQLite', () => {
  test('applies in order, records hashes, and is idempotent', async () => {
    await withDatabase(async (dir, client) => {
      seedTwo(dir);
      expect(
        (
          await applyMigrations(client, dir, {
            engine: 'sqlite',
            now: () => 42,
          })
        ).applied
      ).toHaveLength(2);
      expect(
        (
          await applyMigrations(client, dir, {
            engine: 'sqlite',
            now: () => 43,
          })
        ).applied
      ).toEqual([]);
      await client.run(
        sql`INSERT INTO notes (id, title, score) VALUES ('1', 'hello', 3)`
      );
      expect(
        (await client.query<{ title: string }>(sql`SELECT title FROM notes`))[0]
          ?.title
      ).toBe('hello');
      expect(await readAppliedMigrations(client)).toHaveLength(2);
    });
  });

  test('dry run reports pending without touching the database', async () => {
    await withDatabase(async (dir, client) => {
      seedTwo(dir);
      const plan = await applyMigrations(client, dir, {
        engine: 'sqlite',
        now: () => 1,
        dryRun: true,
      });
      expect(plan.pending).toHaveLength(2);
      expect(plan.applied).toEqual([]);
      expect(await readAppliedMigrations(client)).toEqual([]);
    });
  });

  test('lint gate refuses a destructive migration before executing anything', async () => {
    await withDatabase(async (dir, client) => {
      createAndWriteMigration(dir, {
        name: 'create_notes',
        engine: 'sqlite',
        statements: ['CREATE TABLE notes (id TEXT PRIMARY KEY)'],
        now: () => Date.parse('2026-01-01T12:00:00Z'),
      });
      createAndWriteMigration(dir, {
        name: 'drop_notes',
        engine: 'sqlite',
        statements: ['DROP TABLE notes'],
        now: () => Date.parse('2026-01-01T12:01:00Z'),
      });
      await expect(
        applyMigrations(client, dir, { engine: 'sqlite', now: () => 1 })
      ).rejects.toThrow(/DS001/);
      expect(await readAppliedMigrations(client)).toEqual([]);
    });
  });
});

describe('manifest verification against real SQLite', () => {
  test('editing an applied file blocks apply at manifest verification', async () => {
    await withDatabase(async (dir, client) => {
      seedTwo(dir);
      await applyMigrations(client, dir, { engine: 'sqlite', now: () => 1 });
      const file = join(
        dir,
        present(loadMigrationDirectory(dir).migrations[0], 'first migration')
          .filename
      );
      writeFileSync(
        file,
        `${readFileSync(file, 'utf8')}-- edited after apply\n`,
        'utf8'
      );
      expect(() => loadMigrationDirectory(dir)).toThrow(/manifest/);
      await expect(
        applyMigrations(client, dir, { engine: 'sqlite', now: () => 2 })
      ).rejects.toThrow(/manifest/);
    });
  });

  test('status reports pending then applied', async () => {
    await withDatabase(async (dir, client) => {
      seedTwo(dir);
      expect(
        (await migrationStatus(client, dir)).entries.map((e) => e.state)
      ).toEqual(['pending', 'pending']);
      await applyMigrations(client, dir, { engine: 'sqlite', now: () => 1 });
      const after = await migrationStatus(client, dir);
      expect(after.entries.map((e) => e.state)).toEqual(['applied', 'applied']);
      expect(after.problems).toEqual([]);
    });
  });
});

describe('baseline and rollback against real SQLite', () => {
  test('baseline marks existing schema without executing SQL', async () => {
    await withDatabase(async (dir, client) => {
      seedTwo(dir);
      const loaded = loadMigrationDirectory(dir);
      const done = await baselineMigrations(
        client,
        dir,
        present(loaded.migrations[1], 'second migration').version,
        { engine: 'sqlite', now: () => 7 }
      );
      expect(done).toHaveLength(2);
      expect(
        (await migrationStatus(client, dir)).entries.map((e) => e.state)
      ).toEqual(['applied', 'applied']);
      await expect(
        client.query<{ one: number }>(sql`SELECT 1 AS one FROM notes`)
      ).rejects.toThrow();
    });
  });

  test('a failed transactional migration rolls back and records nothing', async () => {
    await withDatabase(async (dir, client) => {
      createAndWriteMigration(dir, {
        name: 'broken',
        engine: 'sqlite',
        statements: [
          'CREATE TABLE notes (id TEXT PRIMARY KEY)',
          'INSERT INTO missing_table VALUES (1)',
        ],
        now: () => Date.parse('2026-01-01T12:00:00Z'),
      });
      await expect(
        applyMigrations(client, dir, { engine: 'sqlite', now: () => 1 })
      ).rejects.toThrow();
      expect(await readAppliedMigrations(client)).toEqual([]);
      await expect(
        client.query<{ one: number }>(sql`SELECT 1 AS one FROM notes`)
      ).rejects.toThrow();
    });
  });
});

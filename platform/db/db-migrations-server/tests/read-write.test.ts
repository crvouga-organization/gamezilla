import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  loadMigrationDirectory,
  MANIFEST_FILENAME,
} from '@platform/db-migrations-server/read-dir';
import {
  createAndWriteMigration,
  writeMigration,
} from '@platform/db-migrations-server/write';
import { createMigration } from '@platform/db-migrations-shared/migration';
import { removeTree } from '@platform/fs-server/remove-tree';

async function withScratch<T>(fn: (dir: string) => Promise<T> | T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'db-migrations-server-'));
  try {
    return await fn(dir);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

describe('read/write migration directories', () => {
  test('createAndWriteMigration writes the file and a verifiable manifest', async () => {
    await withScratch((dir) => {
      const migration = createAndWriteMigration(dir, {
        name: 'create_notes',
        engine: 'sqlite',
        statements: ['CREATE TABLE notes (id TEXT PRIMARY KEY)'],
        now: () => Date.parse('2026-01-01T12:00:00Z'),
      });
      expect(existsSync(join(dir, migration.filename))).toBe(true);
      expect(existsSync(join(dir, MANIFEST_FILENAME))).toBe(true);
      const loaded = loadMigrationDirectory(dir);
      expect(loaded.migrations.map((m) => m.filename)).toEqual([
        migration.filename,
      ]);
      expect(loaded.manifest).not.toBeNull();
      expect(readFileSync(join(dir, migration.filename), 'utf8')).toContain(
        'CREATE TABLE notes'
      );
    });
  });

  test('writing the same migration twice refuses to overwrite', async () => {
    await withScratch((dir) => {
      const migration = createMigration({
        version: '20260101120000',
        name: 'create_notes',
        engine: 'sqlite',
        statements: ['CREATE TABLE notes (id TEXT PRIMARY KEY)'],
      });
      writeMigration(dir, migration);
      expect(() => writeMigration(dir, migration)).toThrow(/already exists/);
      expect(
        present(loadMigrationDirectory(dir).migrations[0], 'first migration')
          .hash
      ).toBe(migration.hash);
    });
  });

  test('loading a directory with files but no manifest fails closed', async () => {
    await withScratch(async (dir) => {
      writeMigration(
        dir,
        createMigration({
          version: '20260101120000',
          name: 'create_notes',
          engine: 'sqlite',
          statements: ['CREATE TABLE notes (id TEXT PRIMARY KEY)'],
        })
      );
      const { unlinkSync } = await import('node:fs');
      unlinkSync(join(dir, MANIFEST_FILENAME));
      expect(() => loadMigrationDirectory(dir)).toThrow(/manifest/);
    });
  });
});

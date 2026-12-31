// @io-wall-ok filesystem
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextVersion } from '@platform/db-migrations-shared/filename';
import {
  buildManifest,
  serializeManifest,
} from '@platform/db-migrations-shared/hash';
import { createMigration } from '@platform/db-migrations-shared/migration';
import type {
  Migration,
  MigrationEngine,
} from '@platform/db-migrations-shared/types';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { loadMigrationDirectory, MANIFEST_FILENAME } from './read-dir';

export type NewMigrationArgs = {
  readonly name: string;
  readonly engine: MigrationEngine;
  readonly statements: readonly string[];
  readonly now: () => number;
  readonly description?: string;
  readonly transactional?: boolean;
};

export function writeMigration(
  directory: string,
  migration: Migration
): Migration {
  const target = join(directory, migration.filename);
  if (existsSync(target)) {
    throw new Error(`db-migrations: migration file already exists: ${target}`);
  }
  mkdirSync(directory, { recursive: true });
  const existing = loadMigrationDirectory(directory).migrations;
  writeFileSync(target, migration.contents, 'utf8');
  const manifest = buildManifest([...existing, migration]);
  const manifestPath = join(directory, MANIFEST_FILENAME);
  const tmpPath = `${manifestPath}.tmp`;
  writeFileSync(tmpPath, serializeManifest(manifest), 'utf8');
  renameReplacing(tmpPath, manifestPath);
  return migration;
}

export function createAndWriteMigration(
  directory: string,
  args: NewMigrationArgs
): Migration {
  const existing = existsSync(directory)
    ? loadMigrationDirectory(directory).migrations
    : [];
  const migration = createMigration({
    version: nextVersion(
      args.now(),
      existing.map((m) => m.version)
    ),
    name: args.name,
    engine: args.engine,
    statements: args.statements,
    directive: {
      ...(args.transactional === false ? { transactional: false } : {}),
      ...(args.description !== undefined
        ? { description: args.description }
        : {}),
    },
  });
  return writeMigration(directory, migration);
}

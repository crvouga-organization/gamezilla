import { sortMigrations } from './migration';
import type {
  AppliedMigration,
  Migration,
  MigrationStatusEntry,
  StatusProblem,
} from './types';

export type MigrationStatus = {
  readonly entries: readonly MigrationStatusEntry[];
  readonly problems: readonly StatusProblem[];
};

function maxAppliedVersion(
  applied: readonly AppliedMigration[]
): string | undefined {
  let max: string | undefined;
  for (const row of applied) {
    if (max === undefined || row.version > max) max = row.version;
  }
  return max;
}

function entryFor(
  migration: Migration,
  appliedByVersion: Map<string, AppliedMigration>,
  maxApplied: string | undefined,
  problems: StatusProblem[]
): MigrationStatusEntry {
  const row = appliedByVersion.get(migration.version);
  if (row === undefined) {
    if (maxApplied !== undefined && migration.version < maxApplied) {
      problems.push({
        kind: 'non-linear',
        version: migration.version,
        message: `pending migration ${migration.filename} predates the newest applied migration ${maxApplied} — insert migrations in version order only`,
      });
    }
    return {
      version: migration.version,
      name: migration.name,
      state: 'pending',
      hash: migration.hash,
    };
  }
  if (row.hash !== migration.hash) {
    problems.push({
      kind: 'dirty',
      version: migration.version,
      message: `applied migration ${migration.filename} was edited after being applied (hash ${row.hash.slice(0, 12)}… != ${migration.hash.slice(0, 12)}…) — never edit applied migrations; write a new one`,
    });
    return {
      version: migration.version,
      name: migration.name,
      state: 'dirty',
      hash: migration.hash,
      appliedHash: row.hash,
    };
  }
  return {
    version: migration.version,
    name: migration.name,
    state: 'applied',
    hash: migration.hash,
  };
}

function missingEntries(
  applied: readonly AppliedMigration[],
  onDisk: Set<string>,
  problems: StatusProblem[]
): MigrationStatusEntry[] {
  const entries: MigrationStatusEntry[] = [];
  for (const row of applied) {
    if (onDisk.has(row.version)) continue;
    entries.push({
      version: row.version,
      name: row.name,
      state: 'missing',
      appliedHash: row.hash,
    });
    problems.push({
      kind: 'missing',
      version: row.version,
      message: `database records applied migration ${row.version} (${row.name}) but no file on disk has that version`,
    });
  }
  return entries;
}

export function computeStatus(
  migrations: readonly Migration[],
  applied: readonly AppliedMigration[]
): MigrationStatus {
  const ordered = sortMigrations(migrations);
  const appliedByVersion = new Map(applied.map((row) => [row.version, row]));
  const problems: StatusProblem[] = [];
  const entries: MigrationStatusEntry[] = ordered.map((migration) =>
    entryFor(migration, appliedByVersion, maxAppliedVersion(applied), problems)
  );
  entries.push(
    ...missingEntries(applied, new Set(ordered.map((m) => m.version)), problems)
  );
  entries.sort((a, b) =>
    a.version < b.version ? -1 : a.version > b.version ? 1 : 0
  );
  return { entries, problems };
}

export function pendingMigrations(
  migrations: readonly Migration[],
  applied: readonly AppliedMigration[]
): readonly Migration[] {
  const status = computeStatus(migrations, applied);
  if (status.problems.length > 0) {
    throw new Error(
      `db-migrations: refusing to apply — ${status.problems.length} problem(s):\n${status.problems.map((p) => `  ${p.kind} ${p.version}: ${p.message}`).join('\n')}`
    );
  }
  const pendingVersions = new Set(
    status.entries.filter((e) => e.state === 'pending').map((e) => e.version)
  );
  return sortMigrations(
    migrations.filter((m) => pendingVersions.has(m.version))
  );
}

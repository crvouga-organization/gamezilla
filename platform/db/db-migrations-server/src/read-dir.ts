// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMigrationFilename } from '@platform/db-migrations-shared/filename';
import {
  parseManifest,
  verifyManifest,
} from '@platform/db-migrations-shared/hash';
import {
  assertUniqueVersions,
  loadMigration,
  sortMigrations,
} from '@platform/db-migrations-shared/migration';
import type { Manifest, Migration } from '@platform/db-migrations-shared/types';

export const MANIFEST_FILENAME = 'migrations.sum';

export type LoadedMigrationDirectory = {
  readonly directory: string;
  readonly migrations: readonly Migration[];
  readonly manifest: Manifest | null;
};

export function loadMigrationDirectory(
  directory: string
): LoadedMigrationDirectory {
  if (!existsSync(directory)) {
    throw new Error(
      `db-migrations: migrations directory does not exist: ${directory}`
    );
  }
  const filenames = readdirSync(directory).sort().filter(isMigrationFilename);
  const manifestPath = join(directory, MANIFEST_FILENAME);
  if (filenames.length > 0 && !existsSync(manifestPath)) {
    throw new Error(
      `db-migrations: ${String(filenames.length)} migration file(s) in ${directory} but no ${MANIFEST_FILENAME} — generate the manifest instead of hand-maintaining hashes`
    );
  }
  const manifest = existsSync(manifestPath)
    ? parseManifest(readFileSync(manifestPath, 'utf8'))
    : null;
  const migrations = sortMigrations(
    filenames.map((filename) =>
      loadMigration(filename, readFileSync(join(directory, filename), 'utf8'))
    )
  );
  assertUniqueVersions(migrations);
  if (manifest !== null) {
    const verification = verifyManifest(migrations, manifest);
    if (!verification.ok) {
      throw new Error(
        `db-migrations: manifest verification failed for ${directory}:\n${verification.problems.map((p) => `  ${p}`).join('\n')}`
      );
    }
  }
  return { directory, migrations, manifest };
}

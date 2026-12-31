const FILENAME_PATTERN = /^(\d{14})_([a-z][a-z0-9_]*)\.sql$/;
const SLUG_PATTERN = /^[a-z][a-z0-9_]+$/;
const MAX_VERSION_BUMPS = 86_400;

export function isMigrationFilename(filename: string): boolean {
  return FILENAME_PATTERN.test(filename);
}

export function assertMigrationSlug(name: string): void {
  if (!SLUG_PATTERN.test(name) || name.includes('__') || name.endsWith('_')) {
    throw new Error(
      `db-migrations: invalid migration name '${name}' — use snake_case starting with a letter, no '__' or trailing '_'`
    );
  }
}

export function parseMigrationFilename(filename: string): {
  readonly version: string;
  readonly name: string;
} {
  const match = FILENAME_PATTERN.exec(filename);
  const version = match?.[1];
  const name = match?.[2];
  if (version === undefined || name === undefined) {
    throw new Error(
      `db-migrations: invalid migration filename '${filename}' — expected '<YYYYMMDDHHMMSS>_<snake_case_name>.sql'`
    );
  }
  assertMigrationSlug(name);
  return { version, name };
}

export function formatMigrationFilename(version: string, name: string): string {
  if (!/^\d{14}$/.test(version)) {
    throw new Error(
      `db-migrations: version must be a 14-digit timestamp, got '${version}'`
    );
  }
  assertMigrationSlug(name);
  return `${version}_${name}.sql`;
}

function timestampVersion(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return (
    pad(d.getUTCFullYear(), 4) +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds())
  );
}

function nextSecond(version: string): string {
  const ms = Date.parse(
    `${version.slice(0, 4)}-${version.slice(4, 6)}-${version.slice(6, 8)}T${version.slice(8, 10)}:${version.slice(10, 12)}:${version.slice(12, 14)}Z`
  );
  if (Number.isNaN(ms))
    throw new Error(`db-migrations: invalid timestamp version ${version}`);
  return timestampVersion(ms + 1000);
}

export function nextVersion(
  epochMs: number,
  existing: readonly string[]
): string {
  let candidate = timestampVersion(epochMs);
  for (let bump = 0; bump <= MAX_VERSION_BUMPS; bump++) {
    if (!existing.some((version) => version >= candidate)) return candidate;
    candidate = nextSecond(candidate);
  }
  throw new Error('db-migrations: cannot find a fresh migration version');
}

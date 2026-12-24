import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  expectRecord,
  fieldOf,
} from '@pkgs/db-schema-root-harness-ts/json-shape';
import { SIMULATED_ENGINES } from '@pkgs/db-schema-root-harness-ts/reconcile-world-model';
import {
  FORMAL_ROOT,
  LEAN_VERSION,
  REPO_ROOT,
} from '@pkgs/db-schema-root-harness-ts/toolchain';
import { ENGINE_CAPS } from '@pkgs/db-schema-root-shared-ts/dialect-caps';
import { readWorkspaces, workspaceOwner } from '@pkgs/fs-server-ts/workspaces';
import { capture } from '@pkgs/os-server-ts/command';

function trackedSources(): readonly string[] {
  const listed = capture(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      '*.ts',
      '*.tsx',
    ],
    {
      cwd: REPO_ROOT,
    }
  );
  return listed.stdout
    .split('\0')
    .filter((path) => path.length > 0)
    .filter((path) => !/(^|\/)(tests?|node_modules|\.cache)\//.test(path))
    .filter((path) => !/\.test\.tsx?$|\.d\.ts$/.test(path));
}

const SCHEMA_CHANGING =
  /\b(ALTER\s+TABLE|CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|INDEX|SCHEMA|EXTENSION|FUNCTION|VIEW|TYPE)|DROP\s+(?:TABLE|INDEX|COLUMN|VIEW|TYPE|SCHEMA|EXTENSION|FUNCTION)|TRUNCATE\s+TABLE|RENAME\s+(?:TO|COLUMN))\b/i;

type SchemaApproval =
  | string
  | { readonly reason: string; readonly statement: string };
const APPROVED_SCHEMA_SQL: Readonly<Record<string, SchemaApproval>> = {
  'libs/browser-database-scenarios-harness-ts/src/app-page.ts': {
    reason: 'browser simulation work ledger',
    statement:
      'CREATE TABLE IF NOT EXISTS work (place INTEGER PRIMARY KEY AUTOINCREMENT, work INTEGER NOT NULL, part INTEGER NOT NULL CHECK (part >= 0), seen INTEGER)',
  },
  'libs/command-scenarios-harness-ts/src/database.ts': {
    reason:
      'the isolated PostgreSQL emulator removes its query statistics extension before taking the fixture snapshot',
    statement: 'DROP EXTENSION IF EXISTS pg_stat_statements',
  },
  'libs/command-scenarios-harness-ts/src/recipes.ts': {
    reason: 'literal hostile text supplied as a command argument',
    statement: "`'; DROP TABLE spaces; -- ${mark}`",
  },
  'libs/tools-harness-ts/reorg/stored-names.ts': {
    reason:
      'the stored-name scanner recognizes DDL in TypeScript string literals',
    statement: "ts.isStringLiteral(n) && n.text.includes('CREATE TABLE')",
  },
  'libs/tools-harness-ts/scripts/local-verify-lease.ts': {
    reason: 'SQLite leases for running local verification tasks',
    statement:
      'CREATE TABLE IF NOT EXISTS holds (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
  },
  'pkgs/matchmaking-formal-harness-ts/src/lobby-rows.ts':
    'formal harness fixture table for recording matched games',
  'pkgs/db-schema-postgres-shared-ts/src/emit.ts':
    'the closed Postgres emitter',
  'pkgs/db-schema-sqlite-shared-ts/src/emit.ts': 'the closed SQLite emitter',
  'pkgs/db-schema-root-shared-ts/src/contract-suite.ts':
    'contract examples that seed legacy data',
  'pkgs/sync-engine-client-ts/src/local-schema-migrate.ts':
    'the only local cache wipe; cache tables are re-hydrated from the server',
  'pkgs/db-indexes-postgres-shared-ts/src/render-ddl.ts':
    'automatic index management (own lifecycle, not covered by this assurance case)',
  'pkgs/db-indexes-sqlite-shared-ts/src/create-sqlite-port.ts':
    'automatic index management (own lifecycle, not covered by this assurance case)',
  'libs/chess-puzzle-server-ts/src/defer-indexes.ts':
    'known exception: drops indexes during a catalogue load; not covered',
  'libs/db-server-ts/src/postgres-ping-source.ts':
    'known exception: ownership repair; not covered',
  'pkgs/kv-postgres-shared-ts/src/postgres-storage-knobs.ts':
    'known exception: storage parameters and SET UNLOGGED; not covered',
  'pkgs/sql-client-postgres-server-ts/src/impl-emulates-postgres.ts':
    'emulator plumbing',
  'pkgs/sql-client-root-harness-ts/src/toy-kv.ts': 'harness fixture',
  'libs/storage-scenarios-harness-ts/src/fixture-tables.ts': 'harness fixture',
  'libs/space-scenarios-harness-ts/src/space-database.ts': 'harness fixture',
  'pkgs/sql-client-root-shared-ts/src/postgres.ts':
    'test database reset helper',
  'pkgs/sync-engine-harness-ts/src/client-factory-parts.ts': 'harness fixture',
  'libs/infra-server-ts/scripts/inspect-sql.ts':
    'read-only DuckDB/Postgres inspection views',
  'libs/runtime-server-ts/scripts/wipe-dev-db.ts':
    'dev-only database reset script',
  'libs/release-gate-harness-ts/scripts/mobile-setup/progress.ts':
    "a local operator tool's own SQLite checkpoint file; holds no product data",
  'pkgs/db-indexes-postgres-shared-ts/src/create-postgres-port.ts':
    'hypopg extension bootstrap for index planner',
  'pkgs/db-schema-postgres-server-ts/src/emulates-postgres-test-client.ts':
    'test client schema creation',
  'pkgs/db-schema-postgres-shared-ts/src/catalog.ts':
    'reconciler schema namespace creation',
  'pkgs/postgres-sqlite-compat-shared-ts/src/json-functions-sql.ts':
    'SQLite JSON compatibility SQL functions',
  'pkgs/sql-client-postgres-server-ts/src/connect.ts':
    'scoped connection schema creation',
  'pkgs/sql-client-postgres-shared-ts/src/ensure-schema.ts':
    'scoped schema bootstrap',
};

const HATCH =
  /\b(force|allowDestructive|allowDrop|dangerouslyAllow|skipValidation|skipSeal|bypass(Seal|Safety)?|unsafeMode)\b/i;

const SAFE_CFG_NAMES = [
  'TypeOK',
  'LockedStable',
  'ExclusiveLock',
  'AllDeployedSupported',
  'NoDowngrade',
  'ApplyOnce',
  'QueuedSyncable',
  'ColsMonotone',
  'CellsMonotone',
  'ClientColsMonotone',
  'AtomicVisibility',
  'AppStallBounded',
];

function readText(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

function importersOf(
  sources: readonly string[],
  needle: RegExp,
  exemptSuffix: string
): readonly string[] {
  return sources
    .filter((path) => needle.test(readText(path)))
    .filter((path) => !path.endsWith(exemptSuffix))
    .sort();
}

function unapprovedSql(path: string, source: string): boolean {
  const approval = APPROVED_SCHEMA_SQL[path];
  if (typeof approval === 'string') return false;
  const remaining =
    approval === undefined ? source : source.replace(approval.statement, '');
  return SCHEMA_CHANGING.test(remaining);
}

function schemaSqlOffenders(sources: readonly string[]): readonly string[] {
  return sources.filter((path) => unapprovedSql(path, readText(path)));
}

function staleExceptions(sources: readonly string[]): readonly string[] {
  return Object.entries(APPROVED_SCHEMA_SQL).flatMap(([path, approval]) => {
    if (!sources.includes(path)) return [path];
    const text = readText(path);
    const active =
      typeof approval === 'string'
        ? SCHEMA_CHANGING.test(text)
        : text.includes(approval.statement) &&
          SCHEMA_CHANGING.test(approval.statement);
    return active ? [] : [path];
  });
}

function familyHatchUsers(sources: readonly string[]): readonly string[] {
  const family = new Set([
    '@pkgs/db-schema-root-shared-ts',
    '@pkgs/db-schema-postgres-shared-ts',
    '@pkgs/db-schema-postgres-server-ts',
    '@pkgs/db-schema-sqlite-shared-ts',
  ]);
  const ownerOf = workspaceOwner(readWorkspaces(REPO_ROOT), REPO_ROOT);
  return sources
    .filter((path) => {
      const owner = ownerOf(path);
      return (
        owner !== undefined &&
        family.has(owner.name) &&
        path.startsWith(owner.path + '/src/')
      );
    })
    .filter((path) => HATCH.test(readText(path)));
}

function assertDriversAndEmitters(sources: readonly string[]): void {
  expect(
    importersOf(sources, /\bassertSealedPlan\b/, '/sealed-plan.ts')
  ).toEqual([
    'pkgs/db-schema-postgres-shared-ts/src/driver.ts',
    'pkgs/db-schema-sqlite-shared-ts/src/driver.ts',
  ]);
  expect(importersOf(sources, /\bemitServerOperation\b/, '/emit.ts')).toEqual([
    'pkgs/db-schema-postgres-shared-ts/src/driver.ts',
  ]);
  expect(importersOf(sources, /\bemitClientOperation\b/, '/emit.ts')).toEqual([
    'pkgs/db-schema-sqlite-shared-ts/src/driver.ts',
    'pkgs/db-schema-sqlite-shared-ts/src/emit-sqlite-create.ts',
  ]);
}

function assertSafeConfigRetained(): void {
  const cfg = readFileSync(join(FORMAL_ROOT, 'tla', 'safe.cfg'), 'utf8');
  for (const name of SAFE_CFG_NAMES) expect(cfg).toContain(name);
  expect(cfg).toContain('ReadUnderLock = TRUE');
  expect(cfg).toContain('DeployGuard = TRUE');
  expect(cfg).toContain('AllowDrop = FALSE');
  expect(cfg).toMatch(/MaxCrashes = [2-9]/);
  const live = readFileSync(join(FORMAL_ROOT, 'tla', 'liveness.cfg'), 'utf8');
  expect(live).toContain('SPECIFICATION FairSpec');
  expect(live).toContain('Converges');
  expect(live).toContain('ReadUnderLock = TRUE');
  expect(live).toContain('DeployGuard = TRUE');
  expect(live).toContain('LockTimeout = TRUE');
  expect(live).toMatch(/MaxCrashes = [1-9]/);
}

function assertPinsIntact(): void {
  const toolchain = readFileSync(
    join(FORMAL_ROOT, 'lean', 'lean-toolchain'),
    'utf8'
  ).trim();
  expect(toolchain).toBe(`leanprover/lean4:v${LEAN_VERSION}`);
  const pins = readText('pkgs/db-schema-root-harness-ts/mise.toml');
  expect(pins).toContain(`version = "${LEAN_VERSION}"`);
  const manifest = expectRecord(
    JSON.parse(readText('pkgs/db-schema-root-harness-ts/package.json')),
    'package.json'
  );
  const scripts = expectRecord(
    fieldOf(manifest, 'scripts', 'package.json'),
    'package.json scripts'
  );
  expect(fieldOf(scripts, 'test', 'package.json scripts')).toBe(
    'bun test tests'
  );
}

describe('the repository cannot casually bypass the reconciliation guarantees', () => {
  const sources = trackedSources();

  test('no source outside the approved emitters writes schema-changing SQL', () => {
    expect(schemaSqlOffenders(sources)).toEqual([]);
  });

  test('fixture approval covers one occurrence of the exact statement', () => {
    for (const [path, approval] of Object.entries(APPROVED_SCHEMA_SQL)) {
      if (typeof approval === 'string') continue;
      expect(unapprovedSql(path, approval.statement)).toBe(false);
      expect(unapprovedSql(path, approval.statement.repeat(2))).toBe(true);
      expect(
        unapprovedSql(
          path,
          approval.statement + '\nALTER TABLE ledger ADD age int'
        )
      ).toBe(true);
    }
  });

  test('every approved exception still contains schema-changing SQL, so the list only shrinks', () => {
    expect(staleExceptions(sources)).toEqual([]);
  });

  test('only the planners can seal a plan', () => {
    expect(importersOf(sources, /\bsealPlan\b/, '/sealed-plan.ts')).toEqual([
      'pkgs/db-schema-root-shared-ts/src/plan-client.ts',
      'pkgs/db-schema-root-shared-ts/src/plan-server.ts',
    ]);
  });

  test('only the drivers execute a plan and only the emitters render one', () => {
    assertDriversAndEmitters(sources);
  });

  test('the family exposes no force flag, override or destructive option', () => {
    expect(familyHatchUsers(sources)).toEqual([]);
  });

  test('every engine with a capability model is covered by deterministic simulation', () => {
    expect(Object.keys(ENGINE_CAPS).sort()).toEqual(
      [...SIMULATED_ENGINES].sort()
    );
  });

  test('the verification itself cannot be silently weakened', () => {
    assertSafeConfigRetained();
    assertPinsIntact();
  });
});

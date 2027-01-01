import { describe, expect, test } from 'bun:test';
import {
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expectRecord } from '@platform/db-schema-harness/json-shape';
import { SIMULATED_ENGINES } from '@platform/db-schema-harness/reconcile-world-model';
import { fieldOf } from '@platform/db-schema-harness/record-fields';
import {
  FORMAL_ROOT,
  LEAN_VERSION,
  REPO_ROOT,
} from '@platform/db-schema-harness/toolchain';
import { ENGINE_CAPS } from '@platform/db-schema-shared/dialect-caps';
import { temporaryGitDirectory } from '@platform/fs-server/isolated-git';
import { readWorkspaces, workspaceOwner } from '@platform/fs-server/workspaces';
import { capture } from '@platform/os-server/command';

function workingSources(root: string): readonly string[] {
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
    { cwd: root }
  );
  if (listed.status !== 0)
    throw new Error(`Cannot list schema guard inputs: ${listed.stderr}`);
  return listed.stdout
    .split('\0')
    .filter((path) => path.length > 0)
    .filter((path) => !/(^|\/)(tests?|node_modules|\.cache)\//.test(path))
    .filter((path) => !/\.test\.tsx?$|\.d\.ts$/.test(path))
    .filter(
      (path) =>
        lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined
    );
}

test('schema guards follow unstaged renames and fail if source discovery fails', () => {
  using fixture = temporaryGitDirectory(process.env);
  const cwd = fixture.root;
  expect(capture('git', ['init', '--quiet'], { cwd }).status).toBe(0);
  writeFileSync(join(cwd, 'kept.ts'), 'export const value = 1;');
  writeFileSync(join(cwd, 'old.ts'), 'export const value = 2;');
  expect(capture('git', ['add', 'kept.ts', 'old.ts'], { cwd }).status).toBe(0);
  renameSync(join(cwd, 'old.ts'), join(cwd, 'new.ts'));
  expect(workingSources(cwd).toSorted()).toEqual(['kept.ts', 'new.ts']);
  expect(() => workingSources(join(cwd, 'missing'))).toThrow(
    'Cannot list schema guard inputs'
  );
});

const SCHEMA_CHANGING =
  /\b(ALTER\s+TABLE|CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|INDEX|SCHEMA|EXTENSION|FUNCTION|VIEW|TYPE)|DROP\s+(?:TABLE|INDEX|COLUMN|VIEW|TYPE|SCHEMA|EXTENSION|FUNCTION)|TRUNCATE\s+TABLE|RENAME\s+(?:TO|COLUMN))\b/i;

type SchemaApproval =
  | string
  | { readonly reason: string; readonly statement: string };
const APPROVED_SCHEMA_SQL: Readonly<Record<string, SchemaApproval>> = {
  'product/app-shell/app-shell-server/src/install-delivery.ts': {
    reason: 'bootstrap the restricted delivery namespace',
    statement: 'CREATE SCHEMA IF NOT EXISTS delivery_api',
  },
  'platform/sql/browser-database-scenarios-harness/src/app-page.ts': {
    reason: 'browser simulation work ledger',
    statement:
      'CREATE TABLE IF NOT EXISTS work (place INTEGER PRIMARY KEY AUTOINCREMENT, work INTEGER NOT NULL, part INTEGER NOT NULL CHECK (part >= 0), seen INTEGER)',
  },
  'product/app-shell/command-contents-harness/src/database.ts': {
    reason:
      'the isolated PostgreSQL emulator removes its query statistics extension before taking the fixture snapshot',
    statement: 'DROP EXTENSION IF EXISTS pg_stat_statements',
  },
  'product/app-shell/product-server-harness/src/recipes.ts': {
    reason: 'literal hostile text supplied as a command argument',
    statement: "`'; DROP TABLE spaces; -- ${mark}`",
  },
  'platform/matchmaking/matchmaking-formal-harness/src/lobby-rows.ts':
    'formal harness fixture table for recording matched games',
  'platform/db/db-schema-postgres-shared/src/emit.ts':
    'the closed Postgres emitter',
  'platform/db/db-schema-sqlite-shared/src/emit.ts':
    'the closed SQLite emitter',
  'platform/db/db-schema-shared/src/contract-suite.ts':
    'contract examples that seed legacy data',
  'platform/sync-engine/sync-engine-client/src/local-schema-migrate.ts':
    'the only local cache wipe; cache tables are re-hydrated from the server',
  'platform/db/db-indexes-postgres-shared/src/render-ddl.ts':
    'automatic index management (own lifecycle, not covered by this assurance case)',
  'platform/db/db-indexes-sqlite-shared/src/create-sqlite-port.ts':
    'automatic index management (own lifecycle, not covered by this assurance case)',
  'product/games/chess/chess-puzzle-server/src/defer-indexes.ts':
    'known exception: drops indexes during a catalogue load; not covered',
  'platform/kv/kv-postgres-shared/src/postgres-storage-knobs.ts':
    'known exception: storage parameters and SET UNLOGGED; not covered',
  'platform/sql/sql-client-postgres-server/src/impl-emulates-postgres.ts':
    'emulator plumbing',
  'platform/sql/sql-client-harness/src/toy-kv.ts': 'harness fixture',
  'platform/db/storage-scenarios-harness/src/fixture-tables.ts':
    'harness fixture',
  'product/spaces/space-scenarios-harness/src/space-database.ts':
    'harness fixture',
  'product/spaces/solo-spaces-scenarios-harness/src/work.ts':
    'not SQL: a scenario step label that reads "rename to <title>"',
  'platform/sql/sql-client-shared/src/postgres.ts':
    'test database reset helper',
  'platform/sync-engine/sync-engine-harness/src/client-factory-parts.ts':
    'harness fixture',
  'product/infrastructure/infra-server/scripts/inspect-sql.ts':
    'read-only DuckDB/Postgres inspection views',
  'product/app-shell/app-shell-server/scripts/wipe-dev-db.ts':
    'dev-only database reset script',
  'product/developer-tools/release-gate-harness/scripts/mobile-setup/progress.ts':
    "a local operator tool's own SQLite checkpoint file; holds no product data",
  'platform/db/db-indexes-postgres-shared/src/create-postgres-port.ts':
    'hypopg extension bootstrap for index planner',
  'platform/db/db-schema-postgres-server/src/emulates-postgres-test-client.ts':
    'test client schema creation',
  'platform/db/db-schema-postgres-shared/src/catalog.ts':
    'reconciler schema namespace creation',
  'platform/sql/postgres-sqlite-compat-shared/src/json-functions-sql.ts':
    'SQLite JSON compatibility SQL functions',
  'platform/sql/sql-client-postgres-server/src/connect.ts':
    'scoped connection schema creation',
  'platform/sql/sql-client-postgres-shared/src/ensure-schema.ts':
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

const historyPrivileges =
  'product/app-shell/app-shell-server/src/history-privileges.ts';
const historyFunctions = [
  'CREATE OR REPLACE FUNCTION delivery_api.redacted(before_value jsonb, after_value jsonb, field text)',
  'CREATE OR REPLACE FUNCTION delivery_api.redact_history() RETURNS trigger',
  'CREATE OR REPLACE FUNCTION delivery_api.grant_table(target text) RETURNS void',
];

function unapprovedSql(path: string, source: string): boolean {
  if (path === historyPrivileges) {
    const rest = historyFunctions.reduce(
      (text, signature) => text.replace(signature, ''),
      source
    );
    return SCHEMA_CHANGING.test(rest);
  }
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
    '@platform/db-schema-shared',
    '@platform/db-schema-postgres-shared',
    '@platform/db-schema-postgres-server',
    '@platform/db-schema-sqlite-shared',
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
    'platform/db/db-schema-postgres-shared/src/delivery.ts',
    'platform/db/db-schema-postgres-shared/src/driver.ts',
    'platform/db/db-schema-sqlite-shared/src/driver.ts',
  ]);
  expect(importersOf(sources, /\bemitServerOperation\b/, '/emit.ts')).toEqual([
    'platform/db/db-schema-postgres-shared/src/driver.ts',
  ]);
  expect(importersOf(sources, /\bemitClientOperation\b/, '/emit.ts')).toEqual([
    'platform/db/db-schema-sqlite-shared/src/driver.ts',
    'platform/db/db-schema-sqlite-shared/src/emit-sqlite-create.ts',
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
  const pins = readText('platform/db/db-schema-harness/mise.toml');
  expect(pins).toContain(`version = "${LEAN_VERSION}"`);
  const manifest = expectRecord(
    JSON.parse(readText('platform/db/db-schema-harness/package.json')),
    'package.json'
  );
  const scripts = expectRecord(
    fieldOf(manifest, 'scripts', 'package.json'),
    'package.json scripts'
  );
  expect(fieldOf(scripts, 'test', 'package.json scripts')).toBe(
    "bun test --path-ignore-patterns='**/*.contract.test.ts' tests"
  );
  expect(fieldOf(scripts, 'test:contract', 'package.json scripts')).toBe(
    'bun test tests/tla-model.contract.test.ts'
  );
}

function assertEveryModelChecked(): void {
  const checks = readText(
    'platform/db/db-schema-harness/tests/tla-model.contract.test.ts'
  );
  const models = readdirSync(join(FORMAL_ROOT, 'tla'))
    .filter((name) => name.endsWith('.cfg') && !name.endsWith('-wide.cfg'))
    .map((name) => name.slice(0, -'.cfg'.length));
  expect(models).toHaveLength(6);
  for (const model of models) expect(checks).toContain(`('${model}', `);
}

describe('the repository cannot casually bypass the reconciliation guarantees', () => {
  const sources = workingSources(REPO_ROOT);

  test('no source outside the approved emitters writes schema-changing SQL', () => {
    expect(schemaSqlOffenders(sources)).toEqual([]);
  });

  test('only the three history privilege functions may be installed once', () => {
    expect(sources).toContain(historyPrivileges);
    const source = readText(historyPrivileges);
    for (const signature of historyFunctions) {
      expect(source).toContain(signature);
      expect(unapprovedSql(historyPrivileges, source + signature)).toBe(true);
    }
    for (const change of [
      'CREATE FUNCTION delivery_api.other()',
      'ALTER TABLE public.match_history ADD extra int',
    ])
      expect(unapprovedSql(historyPrivileges, source + change)).toBe(true);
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
      'platform/db/db-schema-shared/src/plan-client.ts',
      'platform/db/db-schema-shared/src/plan-server.ts',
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
    assertEveryModelChecked();
  });
});

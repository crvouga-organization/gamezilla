import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { jsonField } from '../scripts/json-fields';
import { type Registry, readRegistry } from './registry';
import { formatSummaryLine, validateRegistry } from './validate-registry';

const FIXTURES = join(import.meta.dirname, 'fixtures-validate');
const REPO = join(FIXTURES, 'repo');
const REPO_BAD_DEPS = join(FIXTURES, 'repo-bad-deps');
const REGISTRIES = join(FIXTURES, 'registries');
const SCRIPT = join(import.meta.dirname, 'validate-registry.ts');

function loadRegistry(file: string): Registry {
  return readRegistry(join(REGISTRIES, file));
}

function errorCodes(result: ReturnType<typeof validateRegistry>): string[] {
  return result.errors.map((e) => e.code);
}

test('accepts a valid registry with zero errors and warnings', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('good.json'),
  });
  expect(result.ok).toBe(true);
  expect(result.errors).toEqual([]);
  expect(result.warnings).toEqual([]);
  expect(formatSummaryLine(result.summary)).toBe(
    'summary: contexts=6 packages=6 apps=1 specFiles=1 deleted=2 errors=0 warnings=0'
  );
});

test('warns on -root- in newName without failing', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('good-root-warning.json'),
  });
  expect(result.ok).toBe(true);
  expect(result.warnings.map((w) => w.code)).toEqual(['root-in-name']);
});

test('fails when a workspace is missing from the registry', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-missing-workspace.json'),
  });
  expect(result.ok).toBe(false);
  expect(errorCodes(result)).toContain('missing-workspace');
});

test('fails when oldPath is missing or oldName mismatches manifest', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-old-path-and-name.json'),
  });
  expect(result.ok).toBe(false);
  expect(errorCodes(result)).toContain('missing-old-path');
  expect(errorCodes(result)).toContain('manifest-name-mismatch');
});

test('fails on case-insensitive duplicate newName and newPath', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-duplicates.json'),
  });
  expect(result.ok).toBe(false);
  expect(errorCodes(result)).toContain('duplicate-new-name');
  expect(errorCodes(result)).toContain('duplicate-new-path');
});

test('fails on unknown context, tier mismatch, and invalid game row', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-contexts.json'),
  });
  expect(result.ok).toBe(false);
  expect(errorCodes(result)).toContain('unknown-context');
  expect(errorCodes(result)).toContain('context-tier-mismatch');
  expect(errorCodes(result)).toContain('invalid-game-row');
});

test('fails on naming standard violations (kebab-case, -ts, layer, language)', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-naming.json'),
  });
  expect(result.ok).toBe(false);
  const codes = errorCodes(result);
  expect(codes).toContain('forbidden-ts-suffix');
  expect(codes).toContain('invalid-new-name');
  expect(codes).toContain('invalid-layer-suffix');
  expect(result.errors.some((e) => e.message.includes('-shared-swift'))).toBe(
    true
  );
});

test('fails on platform -> product tier violation with formatted edge', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-tier.json'),
  });
  expect(result.ok).toBe(false);
  expect(errorCodes(result)).toContain('tier-violation');
  expect(
    result.errors.some(
      (e) => e.message === 'platform/billing-server -> product/payments-shared'
    )
  ).toBe(true);
});

test('fails on game -> other game, game -> game-catalog, and dep -> app', () => {
  const result = validateRegistry({
    repoRoot: REPO_BAD_DEPS,
    registry: loadRegistry('broken-games-and-app-dep.json'),
  });
  expect(result.ok).toBe(false);
  expect(
    result.errors.some(
      (e) =>
        e.code === 'games-violation' &&
        e.message ===
          'product/games/pong/pong-client -> product/games/chess/chess-client'
    )
  ).toBe(true);
  expect(
    result.errors.some(
      (e) =>
        e.code === 'games-violation' &&
        e.message ===
          'product/games/pong/pong-client -> product/game-catalog/game-plugins-shared'
    )
  ).toBe(true);
  expect(
    result.errors.some(
      (e) =>
        e.code === 'tier-violation' &&
        e.message === 'product/chess-client -> apps/api'
    )
  ).toBe(true);
});

test('fails on missing specsFrom, duplicate/unclaimed specs dir, missing specFiles', () => {
  const result = validateRegistry({
    repoRoot: REPO,
    registry: loadRegistry('broken-specs.json'),
  });
  expect(result.ok).toBe(false);
  const codes = errorCodes(result);
  expect(codes).toContain('missing-specs-from');
  expect(codes).toContain('duplicate-spec-dir');
  expect(codes).toContain('unclaimed-spec-dir');
  expect(codes).toContain('missing-spec-file');
});

test('CLI supports --json and exits non-zero on failure', () => {
  const stdout = execFileSync(
    'bun',
    [
      'run',
      SCRIPT,
      '--root',
      REPO,
      '--registry',
      join(REGISTRIES, 'good.json'),
      '--json',
    ],
    { encoding: 'utf8' }
  );
  const parsed: unknown = JSON.parse(stdout);
  expect(jsonField(parsed, 'ok')).toBe(true);
  expect(jsonField(jsonField(parsed, 'summary'), 'errors')).toBe(0);

  let failedExit = false;
  try {
    execFileSync(
      'bun',
      [
        'run',
        SCRIPT,
        '--root',
        REPO,
        '--registry',
        join(REGISTRIES, 'broken-tier.json'),
      ],
      { encoding: 'utf8', stdio: 'pipe' }
    );
  } catch {
    failedExit = true;
  }
  expect(failedExit).toBe(true);
});

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOML } from 'bun';

const ROOT = join(import.meta.dirname, '../../../..');
const MANIFEST = 'apps/api/contract-manifest.json';

type Allowlist = {
  readonly condition?: string;
  readonly paths: readonly string[];
  readonly regexes: readonly string[];
};

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function allowlistsOf(path: string): readonly Allowlist[] {
  const config = TOML.parse(read('.gitleaks.toml')) as {
    readonly allowlists: readonly Allowlist[];
  };
  return config.allowlists.filter(({ paths }) =>
    paths.some((pattern) => new RegExp(pattern).test(path))
  );
}

function isAllowed(path: string, line: string): boolean {
  return allowlistsOf(path).some(({ regexes }) =>
    regexes.some((pattern) => new RegExp(pattern).test(line))
  );
}

// regression: the-secret-scan-could-never-turn-green
test('the secret scan accepts the checksums of the contract manifest and nothing else there', () => {
  const checksums = read(MANIFEST)
    .split('\n')
    .filter((line) => /[0-9a-f]{64}/.test(line));
  expect(checksums.length).toBeGreaterThan(0);
  expect(checksums.filter((line) => !isAllowed(MANIFEST, line))).toEqual([]);
  const checksum = 'a1'.repeat(32);
  expect(isAllowed(MANIFEST, `    "apiKey": "${checksum}",`)).toBe(false);
  expect(isAllowed('apps/api/other.json', checksums[0] ?? '')).toBe(false);
  expect(allowlistsOf(MANIFEST).map(({ condition }) => condition)).toEqual([
    'AND',
  ]);
});

test('an accepted old finding names one commit, file, rule and line', () => {
  const accepted = read('.gitleaksignore')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'));
  expect(accepted.length).toBeGreaterThan(0);
  expect(
    accepted.filter((line) => !/^[0-9a-f]{40}:[^:*]+:[a-z-]+:\d+$/.test(line))
  ).toEqual([]);
  expect(new Set(accepted).size).toBe(accepted.length);
});

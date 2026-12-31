import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOML } from 'bun';

const ROOT = join(import.meta.dirname, '../../../..');
const MANIFEST = 'apps/api/contract-manifest.json';

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? Reflect.get(value, name)
    : undefined;
}

function listed(value: unknown, name: string): readonly unknown[] {
  const list = field(value, name);
  if (!Array.isArray(list)) throw new Error(`the scan rules lack ${name}`);
  return list;
}

function patternsOf(allowlist: unknown, name: string): readonly RegExp[] {
  return listed(allowlist, name).map((pattern) => new RegExp(String(pattern)));
}

function allowlistsOf(path: string): readonly unknown[] {
  return listed(TOML.parse(read('.gitleaks.toml')), 'allowlists').filter(
    (allowlist) =>
      patternsOf(allowlist, 'paths').some((pattern) => pattern.test(path))
  );
}

function isAllowed(path: string, line: string): boolean {
  return allowlistsOf(path).some((allowlist) =>
    patternsOf(allowlist, 'regexes').some((pattern) => pattern.test(line))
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
  expect(
    allowlistsOf(MANIFEST).map((allowlist) => field(allowlist, 'condition'))
  ).toEqual(['AND']);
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

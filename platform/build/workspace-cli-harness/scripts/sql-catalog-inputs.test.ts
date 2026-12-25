import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from './lint-package-inputs';
import { catalogCovers, isSqlCatalogSource } from './sql-catalog';

test('catalog globs cover every production defineTable file', () => {
  const listed = spawnSync(
    'git',
    ['grep', '-l', 'defineTable(', '--', '*.ts'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }
  );
  expect(listed.status === 0 || listed.status === 1).toBe(true);
  const turbo = readFileSync(`${REPO_ROOT}/turbo.json`, 'utf8');
  const missed: string[] = [];
  const unhashed: string[] = [];
  for (const path of listed.stdout.split('\n')) {
    if (!isSqlCatalogSource(path)) continue;
    if (!catalogCovers(path)) missed.push(path);
    if (!turbo.includes(`"$TURBO_ROOT$/${path}"`)) unhashed.push(path);
  }
  expect(missed).toEqual([]);
  expect(unhashed).toEqual([]);
});

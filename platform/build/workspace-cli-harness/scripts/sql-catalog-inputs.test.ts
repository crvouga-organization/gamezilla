import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryGitDirectory } from '@platform/fs-server/isolated-git';
import { REPO_ROOT } from './lint-package-inputs';
import {
  catalogCovers,
  isSqlCatalogSource,
  sqlCatalogFiles,
} from './sql-catalog';
import { sqlVerifySources } from './sql-verify';

test('catalog globs cover every production defineTable file', () => {
  const sources = sqlVerifySources(REPO_ROOT)
    .filter(
      ({ path, text }) =>
        isSqlCatalogSource(path) && text.includes('defineTable(')
    )
    .map(({ path }) => path)
    .sort();
  expect(sqlCatalogFiles(REPO_ROOT)).toEqual(sources);
  const turbo = readFileSync(`${REPO_ROOT}/turbo.json`, 'utf8');
  const missed: string[] = [];
  const unhashed: string[] = [];
  for (const path of sources) {
    if (!catalogCovers(path)) missed.push(path);
    if (!turbo.includes(`"$TURBO_ROOT$/${path}"`)) unhashed.push(path);
  }
  expect(missed).toEqual([]);
  expect(unhashed).toEqual([]);
});

test('SQL checks keep new and renamed tables visible before staging', () => {
  using fixture = temporaryGitDirectory(process.env);
  const cwd = fixture.root;
  execFileSync('git', ['init', '--quiet'], { cwd });
  const dir = 'product/permissions/permissions-shared/src';
  mkdirSync(join(cwd, dir), { recursive: true });
  writeFileSync(join(cwd, '.gitignore'), 'ignored.ts\n');
  for (const name of ['old.ts', 'kept.ts', 'ignored.ts']) {
    writeFileSync(join(cwd, dir, name), 'export const t = defineTable({});');
  }
  execFileSync('git', ['add', '.'], { cwd });
  const moved = `${dir}/new table.tsx`;
  renameSync(join(cwd, dir, 'old.ts'), join(cwd, moved));
  const expected = [`${dir}/kept.ts`, moved];
  expect(sqlCatalogFiles(cwd)).toEqual(expected);
  expect(
    sqlVerifySources(cwd)
      .map(({ path }) => path)
      .sort()
  ).toEqual(expected);
  execFileSync('git', ['add', '-A'], { cwd });
  expect(sqlCatalogFiles(cwd)).toEqual(expected);
  expect(
    sqlVerifySources(cwd)
      .map(({ path }) => path)
      .sort()
  ).toEqual(expected);
});

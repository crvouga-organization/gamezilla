import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@pkgs/fs-server-ts/workspaces';
import { SOURCE_MUTANTS } from '@pkgs/outbox-formal-harness-ts/source-mutants';

const SOURCE_DIR = join(
  workspaceByName(
    readWorkspaces(findWorkspaceRoot(import.meta.dir)),
    '@pkgs/outbox-shared-ts'
  ).directory,
  'src'
);

test('every source mutant still names one place in the outbox source', () => {
  const stale = SOURCE_MUTANTS.filter(
    (mutant) =>
      readFileSync(join(SOURCE_DIR, mutant.file), 'utf8').split(mutant.search)
        .length !== 2
  );
  expect(stale.map((mutant) => mutant.id)).toEqual([]);
});

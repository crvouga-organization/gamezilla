// @io-wall-ok filesystem

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SOURCE_MUTANTS } from '@pkgs/outbox-formal-harness-ts/source-mutants';

const SOURCE_DIR = join(import.meta.dir, '..', '..', 'outbox-shared-ts', 'src');

test('every source mutant still names one place in the outbox source', () => {
  const stale = SOURCE_MUTANTS.filter(
    (mutant) =>
      readFileSync(join(SOURCE_DIR, mutant.file), 'utf8').split(mutant.search)
        .length !== 2
  );
  expect(stale.map((mutant) => mutant.id)).toEqual([]);
});

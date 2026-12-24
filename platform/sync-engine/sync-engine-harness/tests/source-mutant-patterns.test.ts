import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MUTANTS } from '../scripts/mutation-evidence';

const REPO_DIR = join(import.meta.dirname, '../../../..');

test('every source mutant still names one place in the source it injects into', () => {
  const stale = MUTANTS.filter(
    (mutant) =>
      readFileSync(join(REPO_DIR, mutant.file), 'utf8').split(mutant.find)
        .length !== 2
  );
  expect(stale.map((mutant) => mutant.id)).toEqual([]);
});

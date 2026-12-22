// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import * as z from 'zod';
import { REPOSITORY, regressionsHome } from './catalog-files';
import { SCENARIO_GROUPS } from './scenario-groups';

export const KNOWN_BUGS_HOME = 'libs/tools-harness-ts/goal/known-bugs';

const KNOWN_BUG = z.object({ regressionTest: z.string() });

export type FiledRegression = {
  readonly id: string;
  readonly path: string;
};

export function filedRegressions(): readonly FiledRegression[] {
  return SCENARIO_GROUPS.flatMap((group) =>
    readRegressionCorpus(regressionsHome(group)).map(({ id }) => ({
      id,
      path: `${group.home}/regressions/${id}.json`,
    }))
  );
}

export function knownBugTest(id: string): string | null {
  const file = join(REPOSITORY, KNOWN_BUGS_HOME, `${id}.json`);
  return existsSync(file)
    ? KNOWN_BUG.parse(JSON.parse(readFileSync(file, 'utf8'))).regressionTest
    : null;
}

export function unrecordedRegressions(
  filed: readonly FiledRegression[],
  testOf: (id: string) => string | null
): readonly string[] {
  return filed.flatMap(({ id, path }) => {
    const test = testOf(id);
    if (test === path) return [];
    return [
      test === null
        ? `${path} has no entry in ${KNOWN_BUGS_HOME}`
        : `${KNOWN_BUGS_HOME}/${id}.json points to ${test} instead of ${path}`,
    ];
  });
}

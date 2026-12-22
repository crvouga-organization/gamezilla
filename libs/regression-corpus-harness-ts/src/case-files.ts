// @io-wall-ok filesystem
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CATALOG_HOME,
  committedCatalog,
  committedGroupOf,
  REPOSITORY,
  regressionsHome,
  writeCatalog,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import { catalogedRegressions } from '@libs/scenario-catalog-harness-ts/group-catalog';
import { KNOWN_BUGS_HOME } from '@libs/scenario-catalog-harness-ts/regression-records';
import { formatFiles } from '@libs/scenario-player-harness-ts/format-files';
import type { RegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';

function write(path: string, value: unknown): void {
  writeFileSync(join(REPOSITORY, path), `${JSON.stringify(value, null, 2)}\n`);
}

export function fileRegressionCase(
  regression: RegressionCase
): readonly string[] {
  const { id, summary, replay } = regression;
  const group = committedGroupOf(replay.scenario.target);
  const catalog = group === null ? null : committedCatalog(group);
  if (group === null || catalog === null)
    throw new Error(`no target is named ${replay.scenario.target}`);
  const path = `${group.home}/regressions/${id}.json`;
  const knownBug = `${KNOWN_BUGS_HOME}/${id}.json`;
  if (existsSync(join(REPOSITORY, path)))
    throw new Error(`there is already a case named ${id}`);
  mkdirSync(regressionsHome(group), { recursive: true });
  write(path, regression);
  write(knownBug, { summary, regressionTest: path });
  writeCatalog({
    ...catalog,
    regressions: catalogedRegressions(
      readRegressionCorpus(regressionsHome(group))
    ),
  });
  const written = [path, knownBug, `${CATALOG_HOME}/${group.name}.json`];
  formatFiles(written);
  return written;
}

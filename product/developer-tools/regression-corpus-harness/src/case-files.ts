// @io-wall-ok filesystem
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { catalogedRegressions } from '@platform/regression-testing-harness/scenario-catalog';
import {
  catalogPath,
  committedCatalog,
  committedGroupOf,
  REPOSITORY,
  regressionsHome,
  writeCatalog,
} from '@product/scenario-catalog-harness/catalog-files';
import { formatFiles } from '@product/scenario-player-harness/format-files';

function write(path: string, value: unknown): void {
  writeFileSync(join(REPOSITORY, path), `${JSON.stringify(value, null, 2)}\n`);
}

export function fileRegressionCase(
  regression: RegressionCase
): readonly string[] {
  const { id, replay } = regression;
  const group = committedGroupOf(replay.scenario.target);
  const catalog = group === null ? null : committedCatalog(group);
  if (group === null || catalog === null)
    throw new Error(`no target is named ${replay.scenario.target}`);
  const path = `${group.home}/regressions/${id}.json`;
  if (existsSync(join(REPOSITORY, path)))
    throw new Error(`there is already a case named ${id}`);
  mkdirSync(regressionsHome(group), { recursive: true });
  write(path, regression);
  writeCatalog(group, {
    ...catalog,
    regressions: catalogedRegressions(
      readRegressionCorpus(regressionsHome(group))
    ),
  });
  const written = [path, catalogPath(group)];
  formatFiles(written);
  return written;
}

// @io-wall-ok filesystem
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  catalogPath,
  committedCatalog,
  committedGroupOf,
  REPOSITORY,
  regressionsHome,
  writeCatalog,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import { formatFiles } from '@libs/scenario-player-harness-ts/format-files';
import type { RegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import { catalogedRegressions } from '@pkgs/regression-testing-harness-ts/scenario-catalog';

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

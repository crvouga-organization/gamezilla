import { test } from 'bun:test';
import {
  regressionsHome,
  writeCatalog,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import { loadTargets } from '@libs/scenario-catalog-harness-ts/load-targets';
import { SCENARIO_GROUP } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import { scenarioCatalog } from '@pkgs/regression-testing-harness-ts/scenario-catalog';
import { playerRequest } from './player-process';

const TIMEOUT_MS = 120_000;

test(
  'records what the targets of one group cover',
  async () => {
    const group = SCENARIO_GROUP.parse(await playerRequest());
    writeCatalog(
      group,
      scenarioCatalog(
        await loadTargets(group),
        readRegressionCorpus(regressionsHome(group))
      )
    );
  },
  TIMEOUT_MS
);

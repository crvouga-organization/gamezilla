import { test } from 'bun:test';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { scenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  regressionsHome,
  writeCatalog,
} from '@product/scenario-catalog-harness/catalog-files';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { SCENARIO_GROUP } from '@product/scenario-catalog-harness/scenario-groups';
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

import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { scenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  regressionsHome,
  writeCatalog,
} from '@product/scenario-catalog-harness/catalog-files';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { SCENARIO_GROUP } from '@product/scenario-catalog-harness/scenario-groups';
import { playerRequest } from './player-process';
import { runPlayer } from './run-player';

await runPlayer(async () => {
  const group = SCENARIO_GROUP.parse(await playerRequest());
  writeCatalog(
    group,
    scenarioCatalog(
      await loadTargets(group),
      readRegressionCorpus(regressionsHome(group))
    )
  );
});

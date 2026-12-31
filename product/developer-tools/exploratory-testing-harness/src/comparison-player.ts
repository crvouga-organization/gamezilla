// @io-wall-ok platform
import { present } from '@platform/assert-shared/present';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { compareFidelities } from '@platform/exploratory-testing-shared/compare-fidelities';
import { findingArtifact } from '@platform/exploratory-testing-shared/finding-artifact';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { limitsWith } from '@product/scenario-player-harness/player-limits';
import { playerRequest } from '@product/scenario-player-harness/player-process';
import { readScenarioResult } from '@product/scenario-player-harness/replay-request';
import { runPlayer } from '@product/scenario-player-harness/run-player';
import { readComparisonRequest } from './comparison-process';
import type { ComparisonResult } from './fidelity-comparisons';
import { COMPARED_AT } from './fidelity-comparisons';
import { writeJsonFile } from './json-files';

await runPlayer(async () => {
  const { group, out, result, sha, at, campaign } = readComparisonRequest(
    await playerRequest()
  );
  const simulated = readScenarioResult(result);
  const targets = await loadTargets(group);
  const { finding, judgement, ...compared } = await compareFidelities({
    target: present(
      targets.find(({ id }) => id === simulated.scenario.target),
      simulated.scenario.target
    ),
    simulated,
    fidelity: COMPARED_AT,
    limits: limitsWith(wallTimers)(COMPARED_AT),
  });
  const answer: ComparisonResult = {
    ...compared,
    judgement:
      judgement === null
        ? null
        : { ...judgement, reasons: [...judgement.reasons] },
    finding:
      finding === null
        ? null
        : findingArtifact(finding, {
            sha,
            at,
            campaign,
            runtime: `bun ${Bun.version} ${process.platform}-${process.arch}`,
            synthetic: false,
          }),
  };
  writeJsonFile(out, answer);
});

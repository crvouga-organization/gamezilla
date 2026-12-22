// @io-wall-ok platform
import { test } from 'bun:test';
import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { refuseOutsideNetwork } from '@libs/scenario-player-harness-ts/outside-network';
import { limitsWith } from '@libs/scenario-player-harness-ts/player-limits';
import { playerRequest } from '@libs/scenario-player-harness-ts/player-process';
import { readScenarioResult } from '@libs/scenario-player-harness-ts/replay-request';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { wallTimers } from '@pkgs/clock-shared-ts/wall';
import { compareFidelities } from '@pkgs/exploratory-testing-shared-ts/compare-fidelities';
import { findingArtifact } from '@pkgs/exploratory-testing-shared-ts/finding-artifact';
import { readComparisonRequest } from './comparison-process';
import type { ComparisonResult } from './fidelity-comparisons';
import { COMPARED_AT } from './fidelity-comparisons';
import { writeJsonFile } from './json-files';

const NO_TIMEOUT = 0x7fffffff;

test(
  'compares one scenario at two fidelities',
  async () => {
    refuseOutsideNetwork();
    const { group, out, result, sha, at, campaign } = readComparisonRequest(
      await playerRequest()
    );
    const simulated = readScenarioResult(result);
    const targets = await scenarioGroup(group).load();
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
  },
  NO_TIMEOUT
);

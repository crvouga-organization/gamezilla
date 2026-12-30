// @io-wall-ok filesystem

import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { present } from '@platform/assert-shared/present';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import {
  exploreFaults,
  FAULT_PHASES,
} from '@platform/deterministic-scenario-shared/fault-exploration';
import {
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { parseScenario } from '@platform/deterministic-scenario-shared/scenario';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { SCENARIO_GROUP } from '@product/scenario-catalog-harness/scenario-groups';
import * as z from 'zod';
import { refuseOutsideNetwork } from '../src/outside-network';
import { limitsWith } from '../src/player-limits';
import { playerRequest } from '../src/player-process';

const REQUEST = z.object({
  group: SCENARIO_GROUP,
  out: z.string(),
  scenario: z.unknown(),
  maxReplays: z.int().positive(),
  only: z.string().optional(),
  pairs: z.boolean(),
  races: z.boolean().default(false),
  deadlines: z.boolean().default(false),
  phase: z.enum(FAULT_PHASES).optional(),
  second: z
    .object({
      only: z.string().optional(),
      phase: z.enum(FAULT_PHASES).optional(),
    })
    .optional(),
});

test('sweeps fault placements in a passing recording', async () => {
  refuseOutsideNetwork();
  const request = REQUEST.parse(await playerRequest());
  const { group, out, maxReplays, only } = request;
  const scenario = parseScenario(request.scenario);
  const targets = await loadTargets(group);
  const target = present(
    targets.find((t) => t.id === scenario.target),
    scenario.target
  );
  const limits = limitsWith(wallTimers)('in-process');
  const base = await replayScenario(target, scenario, limits);
  const { failures, ...counts } = await exploreFaults({
    target,
    base,
    limits,
    maxReplays,
    only,
    pairs: request.pairs,
    races: request.races,
    deadlines: request.deadlines,
    phase: request.phase,
    second: request.second,
    expired: () => false,
  });
  const failed = base.failure === null ? failures : [base];
  writeFileSync(
    out,
    JSON.stringify({
      target: target.id,
      ...counts,
      complete: base.failure === null && counts.complete,
      baseline: base.failure === null ? 'passed' : 'failed',
      failures: failed.map(({ failure, scenario: recorded }) => ({
        failure,
        replay: scenarioReplay(recorded, failure?.fingerprint ?? null),
      })),
    })
  );
}, 0x7fffffff);

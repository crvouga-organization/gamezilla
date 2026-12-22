// @io-wall-ok filesystem
import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { wallTimers } from '@pkgs/clock-shared-ts/wall';
import { refuseOutsideNetwork } from './outside-network';
import { playerRequest } from './player-process';
import { replayed } from './replay-report';
import type { Replayed } from './replay-request';
import { readReplayRequest } from './replay-request';

const STALL_MS = 120_000;
const NO_TIMEOUT = 0x7fffffff;

test(
  'replays recorded scenarios',
  async () => {
    refuseOutsideNetwork();
    const { group, out, replays } = readReplayRequest(await playerRequest());
    const targets = await scenarioGroup(group).load();
    const results: Replayed[] = [];
    for (const requested of replays)
      results.push(
        await replayed(requested, targets, {
          timers: wallTimers,
          stallMs: STALL_MS,
        })
      );
    writeFileSync(out, JSON.stringify(results));
  },
  NO_TIMEOUT
);

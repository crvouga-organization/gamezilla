// @io-wall-ok filesystem
import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { loadTargets } from '@libs/scenario-catalog-harness-ts/load-targets';
import { wallTimers } from '@pkgs/clock-shared-ts/wall';
import { refuseOutsideNetwork } from './outside-network';
import { limitsWith } from './player-limits';
import { playerRequest } from './player-process';
import { replayed } from './replay-report';
import type { Replayed } from './replay-request';
import { readReplayRequest } from './replay-request';

const NO_TIMEOUT = 0x7fffffff;

test(
  'replays recorded scenarios',
  async () => {
    refuseOutsideNetwork();
    const { group, out, replays } = readReplayRequest(await playerRequest());
    const targets = await loadTargets(group);
    const results: Replayed[] = [];
    for (const requested of replays)
      results.push(await replayed(requested, targets, limitsWith(wallTimers)));
    writeFileSync(out, JSON.stringify(results));
  },
  NO_TIMEOUT
);

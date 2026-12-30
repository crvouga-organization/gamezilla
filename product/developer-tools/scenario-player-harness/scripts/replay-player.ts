// @io-wall-ok filesystem
import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { EXAMPLES } from '../src/example-group';
import { refuseOutsideNetwork } from '../src/outside-network';
import { limitsWith } from '../src/player-limits';
import { playerRequest } from '../src/player-process';
import { replayed } from '../src/replay-report';
import type { Replayed } from '../src/replay-request';
import { readReplayRequest } from '../src/replay-request';
import { exampleTargets } from './example-target';

const NO_TIMEOUT = 0x7fffffff;

test(
  'replays recorded scenarios',
  async () => {
    refuseOutsideNetwork();
    const { group, out, replays } = readReplayRequest(await playerRequest());
    const targets =
      group.targets === EXAMPLES ? null : await loadTargets(group);
    const results: Replayed[] = [];
    for (const requested of replays) {
      const available =
        targets ?? (await exampleTargets(group.home, requested));
      results.push(
        await replayed(requested, available, limitsWith(wallTimers))
      );
    }
    writeFileSync(out, JSON.stringify(results));
  },
  NO_TIMEOUT
);

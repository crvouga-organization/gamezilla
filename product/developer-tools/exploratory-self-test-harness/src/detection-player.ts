// @io-wall-ok platform
import { test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { refuseOutsideNetwork } from '@product/scenario-player-harness/outside-network';
import { playerRequest } from '@product/scenario-player-harness/player-process';
import { readDetectionRequest } from './detection-request';
import { exploreEdited } from './explore-edited';
import { LOADED_EDIT } from './loaded-edit';

const NO_TIMEOUT = 0x7fffffff;
const BEAT_EVERY_MS = 1_000;

function pulse(path: string): (target: string) => void {
  const beat = { at: 0 };
  return (target) => {
    const now = wallClock.now();
    if (now - beat.at < BEAT_EVERY_MS) return;
    beat.at = now;
    writeJsonFile(path, { at: now, target });
  };
}

test(
  'explores one edited module',
  async () => {
    refuseOutsideNetwork();
    const request = readDetectionRequest(await playerRequest());
    const { group, edit, known, budget, sha, at } = request;
    const all = await loadTargets(group);
    const targets = request.targets.map((wanted) =>
      present(
        all.find(({ id }) => id === wanted),
        `the target ${wanted}`
      )
    );
    writeJsonFile(
      request.out,
      await exploreEdited(
        {
          targets,
          budget,
          known,
          sha,
          at,
          source: edit.id,
          runtime: `bun ${Bun.version} ${process.platform}-${process.arch}`,
          loaded: () => LOADED_EDIT.times > 0,
        },
        { clock: wallClock, timers: wallTimers, playing: pulse(request.beat) }
      )
    );
  },
  NO_TIMEOUT
);

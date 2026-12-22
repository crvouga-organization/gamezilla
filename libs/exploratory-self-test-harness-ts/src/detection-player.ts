// @io-wall-ok platform
import { test } from 'bun:test';
import { writeJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import { loadTargets } from '@libs/scenario-catalog-harness-ts/load-targets';
import { refuseOutsideNetwork } from '@libs/scenario-player-harness-ts/outside-network';
import { playerRequest } from '@libs/scenario-player-harness-ts/player-process';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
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

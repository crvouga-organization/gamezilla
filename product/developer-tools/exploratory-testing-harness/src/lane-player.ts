// @io-wall-ok process platform
import { test } from 'bun:test';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { PlannedBatch } from '@platform/exploratory-testing-shared/exploratory-campaign';
import { regressionStarts } from '@product/scenario-catalog-harness/catalog-files';
import { loadTargets } from '@product/scenario-catalog-harness/load-targets';
import { refuseOutsideNetwork } from '@product/scenario-player-harness/outside-network';
import { playerRequest } from '@product/scenario-player-harness/player-process';
import { selected } from './catalog-targets';
import type { LaneRequest } from './exploration-input';
import { readExplorationInput, readLaneRequest } from './exploration-input';
import { exploreLane } from './exploration-lane';
import { readJsonFile, writeJsonFile } from './json-files';

const NO_TIMEOUT = 0x7fffffff;
const TURN_EVERY_MS = 1_000;

function eventLoopTurn(): Promise<void> {
  return new Promise((resolve) => {
    wallTimers.setTimeout(resolve, 0);
  });
}

function heart(path: string) {
  const beat: { at: number; batch: PlannedBatch | null } = {
    at: 0,
    batch: null,
  };
  const turned = { at: 0 };
  const pulse = (now: number): void => {
    beat.at = now;
    writeJsonFile(path, beat);
  };
  return {
    started: (batch: PlannedBatch): void => {
      beat.batch = batch;
      pulse(wallClock.now());
    },
    felt: (target: ScenarioTarget): ScenarioTarget => ({
      ...target,
      play: async (...args) => {
        const now = wallClock.now();
        if (now - turned.at >= TURN_EVERY_MS) {
          turned.at = now;
          pulse(now);
          await eventLoopTurn();
        }
        return target.play(...args);
      },
    }),
  };
}

async function explore(request: LaneRequest): Promise<void> {
  const stop = { requested: false };
  process.on('SIGTERM', () => {
    stop.requested = true;
  });
  const input = readExplorationInput(readJsonFile(request.input));
  const { started, felt } = heart(request.beat);
  const targets = (await loadTargets(request.group))
    .filter(({ id }) => selected(id, request.only))
    .map(felt);
  const report = await exploreLane(
    {
      lane: request.lane,
      group: request.group.name,
      targets,
      regressions: regressionStarts(request.group),
      candidates: request.rechecks ? input.candidates : [],
      input: { ...input, minutes: request.minutes },
      runtime: `bun ${Bun.version} ${process.platform}-${process.arch}`,
      synthetic: false,
    },
    {
      clock: wallClock,
      timers: wallTimers,
      stopRequested: () => stop.requested,
      started,
      save: (checkpoint) => writeJsonFile(request.report, checkpoint),
    }
  );
  writeJsonFile(request.report, report);
}

test(
  'explores one lane',
  async () => {
    refuseOutsideNetwork();
    await explore(readLaneRequest(await playerRequest()));
  },
  NO_TIMEOUT
);

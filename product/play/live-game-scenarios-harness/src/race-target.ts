import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { combineFaults } from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import {
  CONNECTION_FAULTS,
  FAR_AWAY,
  observeConnections,
  watchConnectionFaults,
} from '@platform/room-harness/connection-faults';
import { invariants } from '@platform/room-harness/observations';
import { recoverAll } from '@platform/room-harness/room-actions';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { pauseRaceForEverybody } from '@product/game-session-harness/live-network-system';
import { acceptsRaceStep, RACE_ACTIONS, watchRaceFaults } from './race-actions';
import { RACE_INVARIANTS } from './race-invariants';
import { RACE_PLAYERS, RACE_SIDES } from './race-record';
import { RACE_RESOURCE_INVARIANTS } from './race-resource-invariants';
import type { RaceParts, RaceWorld } from './race-world';
import { openRaceWorld, raceIn } from './race-world';

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...CONNECTION_FAULTS,
  reloadDevice: {
    fault: 'process-restart',
    boundary: 'device process',
    level: 'ordinary',
    contract: 'A player can reload the page in the middle of a race.',
  },
  forgeInput: {
    fault: 'stale-response',
    boundary: 'room inbox',
    level: 'harsh',
    contract:
      'An outdated or hostile device can send any input over its own socket.',
  },
};

const QUARTER = 2_500;

function observeRace(world: RaceWorld): Observation {
  const { status, execution, outcome } = raceIn(world);
  const race = world.record.furthest();
  const choices = RACE_SIDES.map((side) => {
    const choice = world.record.latestChoice(side);
    const counts = race?.inputs.some((input) =>
      input.endsWith(`:${String(choice)}`)
    );
    return choice === null
      ? 'none'
      : `${String(Math.floor(choice / 25))} ${counts === true ? 'counts' : 'waits'}`;
  });
  return {
    ...observeConnections(world),
    status,
    outcome,
    phase: execution?.phase ?? 'none',
    missing: execution?.missing.join(',') ?? '',
    starts: Math.min(4, execution?.generation ?? 0),
    quarter: Math.floor((race?.distance ?? 0) / QUARTER),
    choices: choices.join(', '),
    playersRacing: Object.values(RACE_PLAYERS).filter(world.record.isRacing)
      .length,
    watching: world.record.isRacing('eve'),
  };
}

function raceSystemOf(name: string, parts: RaceParts = {}) {
  return defineSystem<RaceWorld>({
    name,
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    create: (session) => openRaceWorld(session, parts),
    actions: [...RACE_ACTIONS, recoverAll],
    properties: [invariants],
  });
}

export function raceTarget(parts: RaceParts = {}): SystemTarget<RaceWorld> {
  return systemTarget<RaceWorld>({
    id: 'services/live-games',
    title: 'Live games: two players and a watcher in one race',
    domain: 'multiplayer',
    sources: [
      'product/play/game-simulation-shared',
      'product/play/game-session-shared',
      'product/play/game-session-client',
      'product/play/game-session-harness',
      'product/spaces/spaces-shared',
      'platform/room/room-client',
      'platform/room/room-server',
      'platform/room/room-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Three devices run the production live game client against the production room over in-memory sockets that keep order and fall silent after a loss. Screens refresh in virtual time.',
    system: raceSystemOf('live.games', parts),
    faults: FAULTS,
    watchFaults: combineFaults<RaceWorld>(
      watchConnectionFaults,
      watchRaceFaults
    ),
    invariants: [...RACE_INVARIANTS, ...RACE_RESOURCE_INVARIANTS],
    networks: { ordinary: [FAR_AWAY] },
    accepts: acceptsRaceStep,
    observe: observeRace,
    settle: async ({ run, surface: { kit } }) => {
      await run.apply(recoverAll);
      await run.advanceTime(1_500);
      await pauseRaceForEverybody({ kit });
      await run.advanceTime(500);
    },
    elapse: { minMs: 20, maxMs: 35_000 },
    maxSteps: 24,
  });
}

export const LIVE_GAMES_TARGET = raceTarget();

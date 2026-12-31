import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioSetup } from '@platform/deterministic-scenario-shared/scenario';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  combineFaults,
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { isMatchmakingStep } from './api';
import { deviceConnected } from './devices';
import { MATCHMAKING_ACTIONS } from './matchmaking-actions';
import { MATCHMAKING_INVARIANTS } from './matchmaking-invariants';
import { compatiblePairs } from './matchmaking-judge';
import { openWaits } from './matchmaking-ledger';
import { PEOPLE, PLACES } from './matchmaking-people';
import type {
  MatchmakingArgs,
  MatchmakingParts,
  MatchmakingWorld,
} from './matchmaking-world';
import {
  finishAct,
  lookAtEveryWait,
  startMatchmaking,
} from './matchmaking-world';

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  requestArrivesAgain: {
    fault: 'retry',
    boundary: 'device to server, over HTTP',
    level: 'ordinary',
    contract:
      'A device repeats a request whose answer it did not get, and any server can receive the repeat, however late.',
  },
  connection: {
    fault: 'disconnect',
    boundary: 'device link',
    level: 'ordinary',
    contract: 'A device can lose its connection and get it back at any time.',
  },
  answerIsLost: {
    fault: 'partial-completion',
    boundary: 'server to database, after the commit',
    level: 'harsh',
    contract:
      'A connection can break after the database committed and before the server heard so.',
  },
  statementFails: {
    fault: 'transaction-failure',
    boundary: 'server to database, before the commit',
    level: 'harsh',
    contract:
      'A statement can fail, and a worker can be stopped, at any point of a transaction.',
  },
};

function observeMatchmaking({
  ledger,
  devices,
  replicas,
  ports,
  database,
}: MatchmakingWorld): Observation {
  const waits = [...ledger.waits.values()];
  return {
    open: openWaits(ledger).length,
    matched: waits.filter(({ match }) => match !== null).length,
    stopped: waits.filter(({ end }) => end === 'stopped').length,
    givenUp: waits.filter(({ end }) => end === 'unavailable').length,
    groups: new Set(openWaits(ledger).map(({ wait }) => wait.groupSize)).size,
    unavailable: [...ledger.availability.values()].filter(
      ({ available }) => !available
    ).length,
    restricted: ledger.restricted.size,
    offline: [...devices.values()].filter((device) => !device.connected())
      .length,
    servers: replicas.length,
    troubleAhead: database.isExpected(),
    canMatch: compatiblePairs(ledger, ports.clock.now()),
  };
}

function retryRoutes(world: MatchmakingWorld) {
  const requests = [...world.ledger.answers.keys()].reverse();
  return requests.flatMap((id, back) => {
    const request = world.ledger.asked.get(id);
    if (!request) return [];
    const online = PLACES.filter((place) =>
      deviceConnected(world, { person: request.person, place })
    );
    return world.replicas.flatMap((_, server) => [
      [back, server],
      ...online.map((place) => [back, server, place]),
    ]);
  });
}

const watchLinks = directFaults((world: MatchmakingWorld) => {
  const choices = PEOPLE.flatMap((person) =>
    PLACES.map((place) => [
      {
        person,
        place,
        connected: !deviceConnected(world, { person, place }),
      },
    ])
  );
  return {
    connection: {
      choices,
      evidence: choices.filter(([link]) => link?.connected).length,
    },
    requestArrivesAgain: {
      phase: 'retry',
      choices: retryRoutes(world),
      evidence: world.last.redelivered,
    },
  };
});

const START_MS = 1_700_000_000_000;

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: START_MS }),
});

const OVERLAPPING_ACTIONS = [
  'wait',
  'stop',
  'changeRange',
  'requestArrivesAgain',
  'setAvailable',
  'setRestriction',
  'pairUp',
  'pairUpEverywhere',
] as const;

const MOST_ROUNDS = 6;
const LONGEST_PAUSE_MS = 60_000;

export function matchmakingDefinition(
  id: string,
  parts: MatchmakingParts
): SystemDefinition<MatchmakingWorld> {
  const system = defineSystem<MatchmakingWorld, MatchmakingArgs>({
    name: id,
    args: { servers: 2 },
    sample: () => gen(fc.record({ servers: fc.integer({ min: 1, max: 3 }) })),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startMatchmaking(session, args, parts),
    actions: MATCHMAKING_ACTIONS,
  });
  return {
    id,
    title: 'Matchmaking: waits, matches and several servers on one database',
    domain: 'matchmaking',
    sources: [
      'platform/matchmaking/matchmaking-shared',
      'platform/matchmaking/matchmaking-sql-shared',
      'platform/matchmaking/matchmaking-sql-server',
      'platform/matchmaking/matchmaking-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Every server shares one in-memory SQLite database that runs transactions one after another, so lock conflicts between two PostgreSQL transactions are left out.',
    system,
    accepts: isMatchmakingStep,
    overlapping: OVERLAPPING_ACTIONS,
    faults: FAULTS,
    watchFaults: combineFaults<MatchmakingWorld>(
      ({ database }) => database.watchFaults(),
      watchLinks
    ),
    invariants: MATCHMAKING_INVARIANTS,
    observe: observeMatchmaking,
    settle: async ({ surface }) => {
      surface.database.calm();
      surface.lastViews.clear();
      for (const device of surface.devices.values())
        await device.setConnected(true);
      for (let round = 0; round < MOST_ROUNDS; round += 1) {
        const { matches } = await surface.mm.tick();
        if (matches === 0) break;
      }
      await finishAct(surface);
      await lookAtEveryWait(surface);
    },
    elapse: { minMs: 1_000, maxMs: LONGEST_PAUSE_MS },
    maxSteps: 40,
  };
}

export const MATCHMAKING = matchmakingDefinition('services/matchmaking', {});
export const MATCHMAKING_TARGET = systemTarget(MATCHMAKING);

export function matchmakingSetup(
  testId: string,
  args: MatchmakingArgs = { servers: 3 }
): ScenarioSetup {
  return exampleSetup(testId, assertJsonValue(args));
}

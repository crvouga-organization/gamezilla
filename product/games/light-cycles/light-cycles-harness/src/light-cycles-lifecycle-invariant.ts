import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type {
  LifecycleMode,
  LifecycleWorld,
  ResourceSample,
} from './light-cycles-lifecycle-system';

const IDLE: ResourceSample = {
  roomTimers: 0,
  deviceTimers: 0,
  tickSubscriptions: 0,
  roomSubscriptions: 0,
  queuedFrames: 0,
  pendingCommands: 0,
};

const DEVICE_HANDOFF_SUBSCRIPTIONS = 2;
const RUNNING: Readonly<Record<LifecycleMode, ResourceSample>> = {
  'duel-practice': {
    ...IDLE,
    deviceTimers: 2,
    tickSubscriptions: 1,
    roomSubscriptions: 3 + DEVICE_HANDOFF_SUBSCRIPTIONS,
  },
  'quad-shared': {
    ...IDLE,
    roomTimers: 1,
    deviceTimers: 2,
    tickSubscriptions: 1,
    roomSubscriptions: 4 + 2 * DEVICE_HANDOFF_SUBSCRIPTIONS,
  },
};

function checkSample(
  actual: ResourceSample | null,
  expected: ResourceSample
): void {
  if (
    actual === null ||
    Object.entries(expected).some(
      ([name, value]) => Reflect.get(actual, name) !== value
    )
  )
    throw new BrokenContract(
      'unexpected room resources',
      JSON.stringify({ actual, expected })
    );
}

export const ROOM_RESOURCES: SystemInvariant<LifecycleWorld> = {
  id: 'light-cycles.room-resources',
  contract:
    'Each rematch opens a fresh game with a fixed number of timers and subscriptions. Each completed game and closed room releases all resources and pending deliveries.',
  domain: 'resources',
  guarantee: 'resource',
  scope: 'the room and all mounted screens',
  timing: 'step',
  severity: 'high',
  trust: 'proven',
  needs: ['virtualTime'],
  basis:
    'product/games/light-cycles/light-cycles-harness/tests/light-cycles-lifecycle.test.ts',
  evidence:
    'distinct game ids, timers, tick and room subscriptions, pending commands and queued frames',
  check: ({ surface, timeline }) => {
    if (timeline.at(-1)?.action !== 'playRoomLifecycle') return;
    const record = present(surface.records.at(-1), 'the room just played');
    const { mode, requested, games, running, between, after, errors } = record;
    if (
      errors.length > 0 ||
      games.length !== requested ||
      new Set(games).size !== requested ||
      running.length < requested ||
      between.length !== requested
    )
      throw new BrokenContract(
        'room did not complete every game cleanly',
        JSON.stringify({
          mode,
          requested,
          games,
          errors,
          running: running.length,
          between: between.length,
        })
      );
    for (const sample of running) checkSample(sample, RUNNING[mode]);
    for (const sample of between) checkSample(sample, IDLE);
    checkSample(after, IDLE);
  },
};

export const SCREENS_RESUME: SystemInvariant<LifecycleWorld> = {
  id: 'light-cycles.screens-resume',
  contract:
    'After mounting or replacing screens, every player sees the current game updating live by the first second of play after startup.',
  domain: 'recovery',
  guarantee: 'recovery',
  scope: 'every player screen in each game and rematch',
  timing: 'settled',
  severity: 'high',
  trust: 'proven',
  needs: ['virtualTime'],
  basis:
    'product/games/light-cycles/light-cycles-harness/tests/light-cycles-lifecycle.test.ts',
  evidence:
    'the expected game, each screen’s game, live status and number of different positions displayed',
  check: ({ surface }) => {
    for (const { mode, games, screens } of surface.records) {
      for (const [index, game] of games.entries()) {
        const seen = screens[index] ?? [];
        if (
          seen.length !== (mode === 'duel-practice' ? 1 : 2) ||
          seen.some(
            (screen) =>
              screen.game !== game || !screen.live || screen.positions < 2
          )
        )
          throw new BrokenContract(
            'a mounted screen failed to resume live play',
            JSON.stringify({ mode, game, seen })
          );
      }
    }
  },
};

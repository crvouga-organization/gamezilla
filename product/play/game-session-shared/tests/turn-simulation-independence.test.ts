import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { defineGame } from '@product/game-session-shared/game-definition';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import {
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { continuousRaceGame } from './reference-continuous-game';
import { bots, rules } from './reference-game';

function turnOnlyCurrentSession() {
  return {
    ...newGameSession({
      id: 'turn-only-session',
      creator: 'alice',
      position: rules.initial(),
    }),
    black: { kind: 'person' as const, person: 'bob' },
    status: 'active' as const,
    ready: ['white', 'black'],
    startedAt: 0,
    turnStartedAt: 0,
  };
}

function turnOnlyModule(turn: ReturnType<typeof defineGame>) {
  return createSpaceModule(
    assertRoomModuleName('mixed-games'),
    [turn, continuousRaceGame],
    { now: () => 0, random: () => 0, authority: true }
  );
}

function turnOnlyServer(
  turn: ReturnType<typeof defineGame>,
  time: ReturnType<typeof createHarnessClock>,
  schedules: ReturnType<typeof createTimerScheduleStack>,
  current: ReturnType<typeof turnOnlyCurrentSession>
) {
  const module = turnOnlyModule(turn);
  return new RoomServer({
    topic: 'space:turn-only',
    storage: new InMemoryRoomStorage(),
    clock: time.clock,
    effectHandlers: [schedules.handler],
    module: {
      ...module,
      initial: () => ({
        ...module.initial(),
        ...GamesRoomAttr.selected(turn.id),
        ...GameSessionsAttr({ current, history: [] }),
        ...SpaceMembersRoomAttr.seats({
          alice: { joinedAt: '2026-10-23' },
          bob: { joinedAt: '2026-10-23' },
        }),
      }),
    },
  });
}

async function playFirstTurn(
  server: ReturnType<typeof turnOnlyServer>,
  time: ReturnType<typeof createHarnessClock>,
  current: ReturnType<typeof turnOnlyCurrentSession>
): Promise<void> {
  await server.ready;
  await server.injectCommand({
    id: 'first-turn',
    identity: 'alice',
    payload: ChangeGameSession({
      gameId: current.id,
      revision: 0,
      operation: 'move',
      uci: 'advance-token',
      ply: 0,
    }),
  });
  const played = GameSessionsAttr.from(
    await server.readCommittedState()
  ).current;
  expect(played?.fen).toBe('race:1');
  expect(played?.moves.map((move) => move.uci)).toEqual(['advance-token']);
  expect(played?.execution).toBeUndefined();
  expect(time.clock.pendingOneShotCount()).toBe(0);
}

test('installing a simulation beside a turn game does not require simulation timers to play its turns', async () => {
  // regression: mixed-registry-requires-simulation-timers
  const turn = defineGame({
    rules: { ...rules, id: 'turn-race' },
    capabilities: { 'vs-human': {}, 'vs-bot': { bots } },
    turnAutomation: { choose: () => 'advance-token', perform: async () => {} },
  });
  const time = createHarnessClock();
  const schedules = createTimerScheduleStack({
    ...time,
    topic: 'space:turn-only',
    createId: () => 'turn-wake',
  });
  const current = turnOnlyCurrentSession();
  const server = turnOnlyServer(turn, time, schedules, current);
  schedules.bindInject((command) => server.injectCommand(command));
  try {
    await playFirstTurn(server, time, current);
  } finally {
    schedules.dispose();
    server.dispose();
  }
});

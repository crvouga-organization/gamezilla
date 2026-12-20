import { expect, test } from 'bun:test';
import {
  weeklyResults,
  weekStart,
} from '@libs/game-session-client-ts/weekly-standings';
import type { SimulationHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import { simulationRoomFixture } from '@libs/game-session-harness-ts/simulation-room-fixture';
import { GameSessionsChanged } from '@libs/game-session-shared-ts/game-session-commands';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  checkpointRoomSimulation,
  expireRoomSimulation,
} from '@libs/game-session-shared-ts/simulation-room-checkpoint';
import { ROOM_SCHEDULER_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { HandleResult } from '@pkgs/room-root-shared-ts/types';
import {
  createTurnGames,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { SimulationExecution } from '@pkgs/turn-game-shared-ts/simulation-execution';
import { forEverySimulationGame } from '../game-suite';

const gameId = 'weekly-match';
const ts = 30000;
const context = {
  ts,
  identity: ROOM_SERVICE_IDENTITY,
  commandId: 'finish',
  authority: true,
  random: () => 0,
};
const execution: SimulationExecution = {
  epoch: 'first',
  generation: 1,
  inputGeneration: 0,
  tick: 0,
  started: true,
  phase: 'running',
  acknowledged: {},
  missing: [],
  expiresAt: null,
};

function room(
  game: SimulationHarnessGame,
  position: string,
  live: SimulationExecution
) {
  const rules = createTurnGames([game.shared.registration]);
  const players = gameSides(game.shared.registration.rules).map(
    (side) => 'player-' + side
  );
  const initial = simulationRoomFixture(
    { game: game.shared, id: gameId, viewers: [], players, position },
    { now: () => 0 },
    context.random
  ).initial();
  const session = GameSessionsAttr.from(initial).current;
  if (!session) throw new Error('Missing simulation session');
  const current = { ...session, execution: live };
  const state = { ...initial, ...GameSessionsAttr({ current, history: [] }) };
  function scores(change: HandleResult) {
    if (!change.ok) throw new Error(change.error.type);
    const event = change.events.find((event) => GameSessionsChanged.is(event));
    if (!event || !GameSessionsChanged.is(event))
      throw new Error('Missing checkpoint');
    const sessions = event.payload.games;
    const weeks = weeklyResults(sessions, (fen) => rules.forPosition(fen).id);
    return { current: sessions.current, points: weeks.get(weekStart(ts)) };
  }
  return { rules, state, scores, players };
}

function checkCompleted(game: SimulationHarnessGame) {
  const simulation = game.shared.registration.simulation;
  if (!simulation) throw new Error('Missing simulation');
  let finishes = 0;
  for (const example of game.simulationFixtures.examples) {
    const result = simulation.result(
      simulation.codec.decode(example.expectedPosition)
    );
    if (!result) continue;
    finishes++;
    const { rules, state, scores, players } = room(
      game,
      example.initialPosition,
      execution
    );
    const { current, points } = scores(
      checkpointRoomSimulation(
        state,
        context,
        {
          gameId,
          previousEpoch: execution.epoch,
          position: example.expectedPosition,
          execution: {
            ...execution,
            tick: example.ticks,
            phase: 'completed',
          },
        },
        rules
      )
    );
    expect(current?.status).toBe('completed');
    expect(current?.moves).toEqual([]);
    expect(points?.size).toBe(players.length);
    for (const player of players) {
      const expected =
        result.winner === 'draw'
          ? 1
          : player === 'player-' + result.winner
            ? 3
            : 0;
      expect(points?.get(player)?.points).toBe(expected);
    }
  }
  expect(finishes).toBeGreaterThan(0);
}

function checkExpired(game: SimulationHarnessGame) {
  const { rules, state, scores, players } = room(
    game,
    game.shared.registration.rules.initial(),
    {
      ...execution,
      phase: 'paused',
      missing: ['black'],
      expiresAt: ts,
    }
  );
  const { current, points } = scores(
    expireRoomSimulation(
      state,
      { ...context, identity: ROOM_SCHEDULER_IDENTITY },
      { gameId, epoch: execution.epoch, expiresAt: ts },
      rules
    )
  );
  if (players.length === 2) {
    expect(current?.status).toBe('completed');
    expect(points?.get('player-white')?.points).toBe(3);
    expect(points?.get('player-black')?.points).toBe(0);
  } else {
    expect(current?.status).toBe('cancelled');
    expect(points).toBeUndefined();
  }
}

forEverySimulationGame(
  import.meta.path,
  (game) => {
    test('a completed room checkpoint scores all human seats without turn moves', () => {
      checkCompleted(game);
    });

    test('one absent player forfeits a duel but cancels a larger room', () => {
      checkExpired(game);
    });
  },
  ['vs-human']
);

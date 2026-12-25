import type { Clock } from '@platform/clock-shared/types';
import type { RoomState } from '@platform/room-shared/types';
import { assertRoomModuleName } from '@platform/room-shared/types';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import type { Random } from '@platform/uuid-shared/create-id';
import type { GameRegistration } from '@product/game-session-shared/game-definition';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
} from '@product/game-session-shared/game-session-commands';
import { soloGameSession } from '@product/game-session-shared/game-session-local';
import {
  BOT_GAME_SESSION_SIDE,
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { initialHarnessPosition } from './simulation-fixtures';

export function simulationRoomFixture(
  options: {
    readonly game: GameRegistration;
    readonly id: string;
    readonly viewers: readonly string[];
    readonly players?: readonly (string | null)[];
    readonly position?: string;
  },
  clock: Clock,
  random: Random
) {
  const base = createSpaceModule(
    assertRoomModuleName(
      options.game.id.replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')
    ),
    [options.game],
    {
      now: clock.now,
      random,
      authority: true,
    }
  );
  const position =
    options.position ?? initialHarnessPosition(options.game, options.id);
  if (!options.game.registration.rules.recognizes(position))
    throw new Error('The simulation fixture position belongs to another game');
  const game = fixtureGame(options, position);
  const people = game.sides.flatMap((side) =>
    game[side].kind === 'person' ? [game[side].person] : []
  );
  const seats = Object.fromEntries(
    [...people, ...options.viewers].map((id) => [
      id,
      { joinedAt: '2026-10-24' },
    ])
  );
  return {
    ...base,
    connections: {
      ...base.connections,
      view: () => ({ mode: 'full' as const }),
    },
    initial: () => ({
      ...base.initial(),
      ...GamesRoomAttr.selected(options.game.id),
      ...SpaceMembersRoomAttr.seats(seats),
      ...GameSessionsAttr({ current: game, history: [] }),
    }),
  };
}

function fixtureGame(
  options: {
    readonly game: GameRegistration;
    readonly id: string;
    readonly players?: readonly (string | null)[];
  },
  position: string
) {
  const sides = gameSides(options.game.registration.rules);
  const players = options.players ?? ['alice', 'bob'];
  if (players.length !== sides.length)
    throw new Error('The simulation fixture needs one player for every seat');
  const creator = players.find((player) => player !== null);
  if (creator === undefined || creator === null)
    throw new Error('The simulation fixture needs at least one person');
  const game: GameSession = {
    ...newGameSession({ id: options.id, creator, position, sides }),
    ready: [...sides],
    status: 'active',
    startedAt: 0,
    turnStartedAt: 0,
  };
  sides.forEach((side, index) => {
    const player = players[index] ?? null;
    game[side] =
      player === null
        ? BOT_GAME_SESSION_SIDE
        : { kind: 'person', person: player };
  });
  return game;
}

export function simulationRoomCourt(state: RoomState) {
  const game = GameSessionsAttr.from(state).current;
  return game?.execution === undefined
    ? null
    : { position: game.fen, execution: game.execution };
}

export function simulationRoomGame(state: RoomState) {
  const game = GameSessionsAttr.from(state).current;
  return game === null
    ? null
    : { id: game.id, revision: game.revision, status: game.status };
}

export function simulationRoomResult(state: RoomState) {
  const game = GameSessionsAttr.from(state).current;
  if (game?.status !== 'completed') return null;
  return {
    id: game.id,
    revision: game.revision,
    position: game.fen,
    tick: game.execution?.tick,
    outcome: game.outcome,
    reason: game.outcomeReason,
  };
}

export type SimulationRoomOperation = 'rematch' | 'ready' | 'start';

export function simulationRoomChoice(
  game: GameRegistration,
  state: RoomState,
  operation: SimulationRoomOperation,
  at: number
) {
  const current = GameSessionsAttr.from(state).current;
  if (current === null) throw new Error('The simulation room has no game');
  const choice = {
    gameId: current.id,
    revision: current.revision,
    operation,
  } satisfies GameSessionChoice;
  return soloGameSession(current, createTurnGames([game.registration]))
    ? ChangeLocalGameSession({ choice, at })
    : ChangeGameSession(choice);
}

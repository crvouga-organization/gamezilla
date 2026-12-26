import { isMessageEnvelope } from '@platform/message-shared/message';
import { createComposedMessageRouter } from '@platform/message-shared/router';
import type {
  HandleResult,
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { StartPuzzlePlay } from '@product/game-puzzle-shared/play-messages';
import {
  PUZZLE_SESSIONS,
  puzzleSessionCommandPermission,
} from '@product/game-puzzle-shared/puzzle-sessions';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';
import { rulesTrail } from '@product/game-session-harness/game-puzzle-trails';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import type { PuzzleFixture } from '@product/game-session-harness/known-puzzles';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { mergeGameRouterEntries } from '@product/spaces-shared/game';
import { CONFORMANCE_GAMES } from '../../conformance-world';

const session = PUZZLE_SESSIONS.bind(
  createTurnGames(CONFORMANCE_GAMES.map((game) => game.shared.registration))
);

const commands = createComposedMessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
>(mergeGameRouterEntries(session.commandRouters));

const events = createComposedMessageRouter<RoomState, void, RoomState>(
  mergeGameRouterEntries(session.eventRouters)
);

export const HOST = 'host-1';
export const NEXT_HOST = 'host-2';
export const GUEST = 'guest-1';

const PUZZLE_LEADS: ReadonlySet<string> = new Set([HOST, NEXT_HOST]);

function refusedByPermission(
  payload: RoomCommandPayload,
  identity: string
): HandleResult | null {
  if (!isMessageEnvelope(payload) || PUZZLE_LEADS.has(identity)) return null;
  const required = puzzleSessionCommandPermission(payload);
  return required === null
    ? null
    : {
        ok: false,
        error: { type: ROOM_ERROR_TYPE.unauthorized, reason: required.reason },
      };
}

export function idleSession(): RoomState {
  return session.initialState?.() ?? {};
}

function commandIdOf(
  state: RoomState,
  payload: RoomCommandPayload,
  identity: string,
  ts: number
): string {
  return `cmd-${Bun.hash(JSON.stringify([state, payload, identity, ts])).toString(16)}`;
}

export function send(
  state: RoomState,
  payload: RoomCommandPayload,
  identity = HOST,
  ts = 1
): HandleResult {
  return sendAs(state, payload, {
    identity,
    ts,
    id: commandIdOf(state, payload, identity, ts),
  });
}

export function sendAs(
  state: RoomState,
  payload: RoomCommandPayload,
  command: {
    readonly identity: string;
    readonly ts: number;
    readonly id: string;
  }
): HandleResult {
  if (!isMessageEnvelope(payload))
    return {
      ok: false,
      error: { type: ROOM_ERROR_TYPE.invalidCommand, reason: 'no envelope' },
    };
  const refused = refusedByPermission(payload, command.identity);
  if (refused !== null) return refused;
  return commands.dispatch(
    state,
    {
      identity: command.identity,
      ts: command.ts,
      commandId: command.id,
      random: () => 0,
      authority: true,
    },
    payload,
    (_state, _ctx, message) => ({
      ok: false,
      error: {
        type: ROOM_ERROR_TYPE.invalidCommand,
        reason: String(message.type),
      },
    })
  );
}

export function committed(state: RoomState, result: HandleResult): RoomState {
  if (!result.ok)
    throw new Error(`the room refused: ${JSON.stringify(result.error)}`);
  return result.events.reduce<RoomState>(
    (next, event) =>
      isMessageEnvelope(event)
        ? events.dispatch(next, undefined, event, (same) => same)
        : next,
    state
  );
}

export function apply(
  state: RoomState,
  payload: RoomCommandPayload,
  identity = HOST,
  ts = 1
): RoomState {
  return committed(state, send(state, payload, identity, ts));
}

export function startCommand(fixture: PuzzleFixture): RoomCommandPayload {
  return StartPuzzlePlay({
    puzzleId: fixture.record.id,
    fen: fixture.record.position,
    moves: fixture.record.line.join(' '),
  });
}

export function started(fixture: PuzzleFixture, identity = HOST): RoomState {
  return apply(idleSession(), startCommand(fixture), identity);
}

export function puzzleCase(game: TurnHarnessGame) {
  const known = game.fixtures.puzzles;
  const puzzles = game.shared.registration.capabilities.puzzles;
  if (known === undefined || puzzles === undefined)
    throw new Error(`${game.label} offers no puzzles`);
  const rules = game.shared.turnGame.rules;
  const puzzleGame: PuzzleGame = { rules, puzzles };
  const long = known.find((fixture) => fixture.solution.length >= 2);
  if (long === undefined)
    throw new Error(
      `${game.label}: name a known puzzle of two solver moves or more`
    );
  return {
    known,
    long,
    rules,
    puzzles,
    puzzleGame,
    layout: puzzleLineLayout(puzzles),
    trail: (fixture: PuzzleFixture) => rulesTrail(rules, fixture.record),
    labelOf: (position: string, action: string) =>
      rules.play(position, action, '', [])?.label ?? null,
  };
}

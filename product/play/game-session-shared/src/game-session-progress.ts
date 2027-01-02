import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import { positionEdition } from '@platform/turn-game-shared/game-capabilities';
import type { GroupedSaves } from '@product/spaces-shared/game';
import {
  GameSessionAbsencePaused,
  GameSessionProgressed,
  type GameSessionProgressedPayload,
  GameSessionsChanged,
} from './game-session-commands';
import type { GameSession, GameSessions } from './game-session-state';
import { GameSessionsAttr } from './game-session-state';

function canProgress(before: GameSession, after: GameSession): boolean {
  return (
    before.id === after.id &&
    before.status === 'active' &&
    positionEdition(before.fen) === positionEdition(after.fen)
  );
}

function appendedMoves(
  previous: GameSessions,
  next: GameSessions
): GameSession['moves'] | null {
  const before = previous.current;
  const after = next.current;
  if (
    before === null ||
    after === null ||
    !canProgress(before, after) ||
    previous.history.length !== next.history.length ||
    after.moves.length <= before.moves.length
  )
    return null;
  const base = before.moves.length;
  if (base > 0) {
    const last = present(before.moves[base - 1], 'before.moves[base - 1]');
    const kept = present(after.moves[base - 1], 'after.moves[base - 1]');
    if (last.uci !== kept.uci || last.san !== kept.san) return null;
  }
  return after.moves.slice(base);
}

export function compactGameSessionEvents(
  state: RoomState,
  events: readonly Message[]
): Message[] {
  let games = GameSessionsAttr.from(state);
  return events.map((event) => {
    if (!GameSessionsChanged.is(event)) return event;
    const next = event.payload.games;
    const appended = appendedMoves(games, next);
    const previous = games;
    games = next;
    if (appended === null || next.current === null) return event;
    return GameSessionProgressed({
      game: { ...next.current, moves: [] },
      base: present(previous.current, 'previous.current').moves.length,
      moves: [...appended],
      commandId: event.payload.commandId,
      reason: event.payload.reason,
    });
  });
}

export function compactGameSessionResult(
  state: RoomState,
  result: HandleResult
): HandleResult {
  return result.ok
    ? { ...result, events: compactGameSessionEvents(state, result.events) }
    : result;
}

export function progressedGameSessions(
  games: GameSessions,
  progress: GameSessionProgressedPayload
): GameSessions {
  const before = games.current;
  if (
    before === null ||
    !canProgress(before, progress.game) ||
    before.moves.length !== progress.base
  )
    return games;
  return {
    ...games,
    current: { ...progress.game, moves: [...before.moves, ...progress.moves] },
  };
}

// JSON drops keys whose value is undefined, so a game reloaded from
// storage (or a restarted room) is the same game with fewer such keys.
// Compare history on that serialized shape, or devices holding the
// in-memory form reject the next GameSessionsChanged and keep the
// old game (and its hands) while private deal events still arrive.
function withoutUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutUndefined);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, withoutUndefined(entry)])
  );
}

function sameGame(a: GameSession, b: GameSession | undefined): boolean {
  return (
    b !== undefined && plainDeepEqual(withoutUndefined(a), withoutUndefined(b))
  );
}

function keepsHistoryPrefix(
  previous: GameSessions,
  next: GameSessions
): boolean {
  return (
    previous.history.length <= next.history.length &&
    previous.history.every((game, index) => sameGame(game, next.history[index]))
  );
}

export function preservesSessionHistory(
  previous: GameSessions,
  next: GameSessions
): boolean {
  const before = previous.current;
  if (!keepsHistoryPrefix(previous, next)) return false;
  if (
    next.current &&
    previous.history.some((game) => game.id === next.current?.id)
  )
    return false;
  if (!before) return true;
  if (next.current?.id !== before.id)
    return (
      next.history.length === previous.history.length + 1 &&
      sameGame(before, next.history[previous.history.length])
    );
  if (next.history.length !== previous.history.length) return false;
  if (before.status === 'completed' || before.status === 'cancelled')
    return sameGame(before, next.current);
  return positionEdition(before.fen) === positionEdition(next.current.fen);
}

export const gameSessionGroupedSaves: GroupedSaves = {
  mayWait(event) {
    if (GameSessionAbsencePaused.is(event)) return true;
    if (GameSessionsChanged.is(event)) {
      const current = event.payload.games.current;
      return (
        current !== null &&
        (current.status === 'configuring' || current.status === 'active') &&
        current.execution === undefined &&
        current.tournamentId === undefined &&
        current.tournamentPairing === undefined
      );
    }
    if (!GameSessionProgressed.is(event)) return false;
    const { status, execution } = event.payload.game;
    return status === 'active' && execution === undefined;
  },
  keepers(state) {
    const game = GameSessionsAttr.from(state).current;
    if (game === null || game.status === 'configuring') return [];
    return game.sides.flatMap((side) =>
      game[side].kind === 'person' ? [game[side].person] : []
    );
  },
};

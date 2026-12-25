import type { MatchTurnLimit } from '@platform/turn-game-shared/game-rules';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  standInSides,
  TURN_GRACE_MS,
  turnDueMs,
} from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerOwner } from '@product/game-matchmaking-shared/multiplayer-roster';

export const TURN_LOW_MS = 10_000;

export function turnLeftMs(
  game: MultiplayerGame,
  side: MultiplayerSide,
  at: { readonly limit: MatchTurnLimit; readonly nowMs: number }
): number {
  const full = at.limit.seconds * 1_000;
  const due = turnDueMs(game);
  if (
    due === null ||
    game.turn !== multiplayerOwner(game, side) ||
    standInSides(game).includes(side)
  )
    return full;
  return Math.min(full, Math.max(0, due - TURN_GRACE_MS - at.nowMs));
}

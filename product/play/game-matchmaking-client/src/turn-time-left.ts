import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@libs/game-matchmaking-shared-ts/game-state';
import {
  standInSides,
  TURN_GRACE_MS,
  turnDueMs,
} from '@libs/game-matchmaking-shared-ts/match-turn-limit';
import { multiplayerOwner } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import type { MatchTurnLimit } from '@pkgs/turn-game-shared-ts/game-rules';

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

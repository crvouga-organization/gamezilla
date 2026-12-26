import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { turnDueMs } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { multiplayerDeadlineMs } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';

function unrecordedLiveResult(
  shown: MultiplayerGame | null,
  stored: MultiplayerGame | null
): string | null {
  return shown !== null &&
    shown.outcome !== 'ongoing' &&
    stored?.id === shown.id &&
    stored.outcome === 'ongoing' &&
    stored.turn === ''
    ? shown.id
    : null;
}

function untimedTurn(game: MultiplayerGame): boolean {
  return (
    game.outcome === 'ongoing' &&
    game.paused_at_ms === null &&
    turnDueMs(game) === null
  );
}

export function multiplayerSettleDue(
  shown: MultiplayerGame | null,
  stored: MultiplayerGame | null,
  nowMs: number,
  turnLimited = false
): string | null {
  if (shown === null) return null;
  const unrecorded = unrecordedLiveResult(shown, stored);
  if (unrecorded !== null) return unrecorded;
  if (turnLimited && untimedTurn(shown)) return shown.id;
  const deadline = multiplayerDeadlineMs(shown);
  return deadline !== null && nowMs >= deadline ? shown.id : null;
}

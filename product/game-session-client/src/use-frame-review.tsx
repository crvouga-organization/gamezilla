import { gameSessionWinners } from '@product/game-session-shared/game-session-outcome';
import type {
  GameSession,
  GameSessionSide,
} from '@product/game-session-shared/game-session-state';
import { t } from '@lingui/core/macro';
import { useTurnGames } from '@platform/turn-game-client/turn-games-context';
import type { ReviewedOutcome } from '@platform/turn-game-shared/game-companion';
import { createMemo } from 'solid-js';
import { useSeatNames } from './game-session-status';
import {
  type ReviewedGame,
  useCompanionReading,
} from './use-companion-reading';
import { useCompanionReview } from './use-companion-review';
import type { GameSessionReview } from './use-game-session-review';
import type { GameSessionScreenModel } from './use-game-session-screen';

const CELEBRATION_MS = 1500;

function outcomeFor(
  game: GameSession,
  side: GameSessionSide | null
): ReviewedOutcome | null {
  const winners = gameSessionWinners(game);
  if (side === null || winners.length === 0) return null;
  if (winners.length === game.sides.length) return 'drawn';
  return winners.includes(side) ? 'won' : 'lost';
}

export function useFrameReview(
  model: GameSessionScreenModel,
  review: GameSessionReview
) {
  const rules = useTurnGames();
  const names = useSeatNames(model);
  const finished = createMemo(() => {
    if (model.current()?.status === 'active') return null;
    const game = review.game();
    const over = game?.status === 'completed' || game?.status === 'cancelled';
    return over ? game : null;
  });
  const subject = (): ReviewedGame | null => {
    const game = finished();
    const turns = game === null ? undefined : rules.turnsForPosition(game.fen);
    if (game === null || turns === undefined) return null;
    const played = game.moves.map((move) => move.uci);
    return {
      id: game.id,
      owner: model.myId(),
      position: game.fen,
      moves: turns.moves(game.fen, '', played),
      viewer: model.mySide(),
      privateHand: model.ownHand(),
      outcome: outcomeFor(game, model.mySide()),
    };
  };
  const reading = useCompanionReading(subject, () => CELEBRATION_MS);
  const sides = createMemo(() =>
    (finished()?.sides ?? []).map((side) => ({
      side,
      name: side === model.mySide() ? t`You` : names[side](),
      you: side === model.mySide(),
    }))
  );
  return useCompanionReview(
    reading,
    () => finished()?.id ?? '',
    sides,
    review.seek
  );
}

import { gameSessionWinners } from '@libs/game-session-shared-ts/game-session-outcome';
import { simulationMilestoneMoves } from '@libs/game-session-shared-ts/game-session-position';
import type {
  GameSession,
  GameSessionSide,
} from '@libs/game-session-shared-ts/game-session-state';
import { t } from '@lingui/core/macro';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { ReviewedOutcome } from '@pkgs/turn-game-shared-ts/game-companion';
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
    const game = review.game();
    const over = game?.status === 'completed' || game?.status === 'cancelled';
    return over ? game : null;
  });
  const subject = (): ReviewedGame | null => {
    const game = finished();
    if (game === null) return null;
    const turns = rules.turnsForPosition(game.fen);
    const played = game.moves.map((move) => move.uci);
    const moves =
      turns !== undefined
        ? turns.moves(game.fen, '', played)
        : simulationMilestoneMoves(game, rules);
    if (moves.length === 0) return null;
    return {
      id: game.id,
      position: game.fen,
      moves,
      viewer: model.mySide(),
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

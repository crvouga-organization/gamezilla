import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { isFinished } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  type ReviewedGame,
  useCompanionReading,
} from '@libs/game-session-client-ts/use-companion-reading';
import { useCompanionReview } from '@libs/game-session-client-ts/use-companion-review';
import { t } from '@lingui/core/macro';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { ReviewedOutcome } from '@pkgs/turn-game-shared-ts/game-companion';
import { createMemo } from 'solid-js';
import type { OwnBoard } from './use-own-board';

function matchedOutcome(
  game: MultiplayerGame,
  viewer: ReturnType<typeof multiplayerSideOf>
): ReviewedOutcome | null {
  if (viewer === null || !isFinished(game.outcome)) return null;
  if (game.outcome === 'draw') return 'drawn';
  return game.outcome === viewer ? 'won' : 'lost';
}

function reviewedMatchedGame(
  game: MultiplayerGame,
  moves: ReturnType<OwnBoard['moves']>,
  myId: string
): ReviewedGame {
  const viewer = multiplayerSideOf(game, myId);
  return {
    id: game.id,
    position: game.fen,
    moves: moves.map((move) => ({
      ...(move.action === undefined ? {} : { action: move.action }),
      label: move.san,
      before: move.before,
      after: move.after,
    })),
    viewer,
    outcome: matchedOutcome(game, viewer),
  };
}

export function useMatchedCompanion(
  data: {
    readonly game: () => MultiplayerGame | null;
    readonly myId: () => string;
  },
  view: OwnBoard
) {
  const presentation = useGamePresentation();
  const finished = createMemo(() => {
    const game = data.game();
    return game !== null && game.outcome !== 'ongoing' ? game : null;
  });
  const subject = (): ReviewedGame | null => {
    const game = finished();
    const moves = view.moves();
    if (game === null || moves.length === 0) return null;
    return reviewedMatchedGame(game, moves, data.myId());
  };
  const reading = useCompanionReading(subject, () => 1500);
  const sides = createMemo(() => {
    const game = finished();
    if (game === null) return [];
    const viewer = multiplayerSideOf(game, data.myId());
    const labelOf = presentation(game.fen).sideLabel;
    return multiplayerSides(game).map((side) => ({
      side,
      name: side === viewer ? t`You` : labelOf(side),
      you: side === viewer,
    }));
  });
  return useCompanionReview(
    reading,
    () => finished()?.id ?? '',
    sides,
    view.chooseMove
  );
}

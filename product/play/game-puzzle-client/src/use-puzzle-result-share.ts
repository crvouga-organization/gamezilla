import type { Accessor } from 'solid-js';
import { useDailyPuzzleStanding } from './puzzle-feed-daily';
import { usePuzzleGame } from './puzzle-feed-game-context';
import type { PuzzleShareModel } from './puzzle-feed-play-screen-model';
import { useDailyShare } from './use-daily-share';
import { useGameTitle } from './use-game-title';
import { usePuzzleShare } from './use-puzzle-share';

export function usePuzzleResultShare(
  puzzleId: Accessor<string | null>
): Accessor<PuzzleShareModel | null> {
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const link = usePuzzleShare(puzzleId);
  const standing = useDailyPuzzleStanding(puzzleId);
  const share = useDailyShare();
  return () => {
    const daily = standing();
    if (daily === null || daily.score === null) return link();
    const game = { id: gameId, title: title(gameId) };
    return { onShare: () => share(game, daily) };
  };
}

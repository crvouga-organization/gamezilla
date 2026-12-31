import type { Accessor } from 'solid-js';
import { useDailyPuzzleStanding } from './puzzle-feed-daily';
import { usePuzzleGame } from './puzzle-feed-game-context';
import type { PuzzleShareModel } from './puzzle-feed-play-screen-model';
import { puzzleMessage } from './share-result';
import { useDailyShare } from './use-daily-share';
import { useGameTitle } from './use-game-title';
import type { PuzzleFeedPlayerChromeModel } from './use-puzzle-feed-player-state';
import { usePuzzleShare } from './use-puzzle-share';
import { useShareOut } from './use-share-out';

export function usePuzzleResultShare(
  p: PuzzleFeedPlayerChromeModel
): Accessor<PuzzleShareModel | null> {
  const puzzleId = () => (p.isSpectator() ? null : p.puzzleId());
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const link = usePuzzleShare(puzzleId);
  const standing = useDailyPuzzleStanding(puzzleId);
  const share = useDailyShare();
  const send = useShareOut();
  return () => {
    const daily = standing();
    const id = puzzleId();
    if (!id) return null;
    const game = { id: gameId, title: title(gameId) };
    if (daily?.score) return { onShare: () => share(game, daily) };
    const result = puzzleMessage(game.title, {
      id,
      status: p.status(),
      helped: p.attempt.helped() || p.hintStage() !== 'none',
      failed:
        p.statusKind() === 'failed' || p.completion()?.outcome === 'failed',
    });
    return result ? { onShare: () => send(result) } : link();
  };
}

import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { PuzzleFeedback } from './puzzle-feed-client';

export function usePuzzleFeedback(): PuzzleFeedback {
  const cues = useGameCuePort();
  return {
    onCorrectMove: () => {
      cues.play('puzzle-correct');
    },
    onWrongMove: () => {
      cues.play('puzzle-wrong');
    },
    onSolved: () => {
      cues.play('puzzle-solved');
    },
    onRatingComplete: (delta) => {
      if (delta > 0) cues.play('rating-gain');
      if (delta < 0) cues.play('rating-loss');
    },
  };
}

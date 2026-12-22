import { PuzzleReviewAttr } from '@libs/game-puzzle-shared-ts/puzzle-review-selection';
import type { JSX } from '@solidjs/web';
import type { GamePuzzlesClient } from './puzzle-client';
import { PuzzlePlayScreen } from './puzzle-play-screen';
import { PuzzleReviewScreen } from './puzzle-review-screen';
import {
  STORY_HOST_SOLVING,
  STORY_PUZZLES,
  StoryPuzzleTraining,
  trainingTables,
} from './puzzle-story-training.example';

const [TRAP] = STORY_PUZZLES;

export function StoryPuzzleWatching(props: {
  readonly client: Partial<GamePuzzlesClient>;
}): JSX.Element {
  return (
    <StoryPuzzleTraining
      role="guest"
      state={STORY_HOST_SOLVING}
      tables={trainingTables()}
      client={props.client}
    >
      {() => <PuzzlePlayScreen />}
    </StoryPuzzleTraining>
  );
}

export function StoryPuzzleReviewing(props: {
  readonly client: Partial<GamePuzzlesClient>;
}): JSX.Element {
  return (
    <StoryPuzzleTraining
      tables={trainingTables()}
      client={props.client}
      state={{
        ...PuzzleReviewAttr.selectedReviewPuzzleId(TRAP.id),
        ...PuzzleReviewAttr.selectedReviewSolveIdx(3),
      }}
    >
      {() => <PuzzleReviewScreen />}
    </StoryPuzzleTraining>
  );
}

import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import { derivePuzzleRatingChange } from '@product/game-puzzle-shared/rating-change';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import { usePuzzleInteractions } from './puzzle-feed-play-queries';
import type {
  PuzzleResultModel,
  PuzzleShownRatingChange,
} from './puzzle-feed-play-screen-model';
import type { PuzzleFeedPlayerChromeModel } from './use-puzzle-feed-player-state';
import { usePuzzleFeedback } from './use-puzzle-feedback';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';
import { usePuzzleRatingEvents } from './use-puzzle-rating-events';
import { usePuzzleRatingFeedback } from './use-puzzle-rating-feedback';

const noopRating = (): void => {};

function usePuzzleShownRatingChange(
  puzzleId: Accessor<string>
): Accessor<PuzzleShownRatingChange> {
  const events = usePuzzleRatingEvents();
  const interactions = usePuzzleInteractions(puzzleId);
  const change = createMemo(() =>
    derivePuzzleRatingChange({
      puzzleId: puzzleId(),
      interactions: interactions.rows(),
      ratingEvents: events.events(),
    })
  );
  return () => {
    if (events.isLoading() || !interactions.ready()) return null;
    const current = change();
    if (current.kind === 'unrated') return 'unrated';
    return current.kind === 'rated' ? current.delta : null;
  };
}

export function usePuzzleResult(p: PuzzleFeedPlayerChromeModel): {
  readonly model: Accessor<PuzzleResultModel>;
  readonly ratingChange: Accessor<PuzzleShownRatingChange>;
} {
  const myId = useMyId();
  const { provisional } = usePuzzleProfileRatings(myId);
  const ratingChange = usePuzzleShownRatingChange(p.puzzleId);
  const model = createMemo<PuzzleResultModel>(() => ({
    completion: p.completion(),
    displayRating: p.completion()?.ratingAfter ?? 0,
    provisional: provisional(),
    puzzleRating: Math.max(0, p.rating()),
    themes: p.themes(),
  }));
  return { model, ratingChange };
}

function RatingFeedback(props: {
  readonly completion: Accessor<PuzzleCompletion>;
  readonly enabled: Accessor<boolean>;
}): JSX.Element {
  const feedback = usePuzzleFeedback();
  usePuzzleRatingFeedback({
    completion: props.completion,
    feedbackEnabled: props.enabled,
    onDisplayRatingChange: noopRating,
    onRatingComplete: feedback.onRatingComplete,
  });
  return null;
}

/**
 * The rating's feedback cue for a puzzle finished on this board: played
 * for an attempt that was being solved here, never for one restored
 * already over.
 */
export function PuzzleResultFeedback(props: {
  readonly model: PuzzleFeedPlayerChromeModel;
}): JSX.Element {
  const enabled = createMemo<boolean>((wasSolving) => {
    const status = props.model.status();
    return status === 'loading' || status === 'idle'
      ? false
      : status === 'solving' || wasSolving === true;
  });
  return (
    <Show when={props.model.completion()}>
      {(current) => <RatingFeedback completion={current} enabled={enabled} />}
    </Show>
  );
}

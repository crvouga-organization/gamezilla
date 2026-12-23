import type { PuzzleOutcomeKind } from '@product/game-puzzle-shared/interaction-entities';
import { AttemptHistory } from '@platform/game-companion-client/review';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type PuzzleReviewStatus =
  | 'unselected'
  | 'loading'
  | 'unavailable'
  | 'ready';

export type PuzzleReviewScreenViewProps = {
  readonly status: PuzzleReviewStatus;
  /** How the reviewed attempt went, once the log has it. */
  readonly outcome?: PuzzleOutcomeKind | null | undefined;
  /** The puzzle's own rating; 0 before the puzzle is known. */
  readonly puzzleRating: number;
  /** The replay board and its move list, shown when `ready`. */
  readonly board?: JSX.Element;
  readonly unavailableAction?: JSX.Element;
  /** The host already scrolls and pads the page (the personal stats route). */
  readonly nested?: boolean | undefined;
  readonly revisit?: boolean | undefined;
  readonly onBackToLog: () => void;
};

function UnavailableReview(props: {
  review: PuzzleReviewScreenViewProps;
}): JSX.Element {
  return (
    <>
      <Empty
        scope="page"
        subject="puzzle"
        title={<Trans>Puzzle unavailable</Trans>}
        body={
          <Trans>
            This puzzle is not on this device yet. It shows here once your
            puzzles have synced.
          </Trans>
        }
        action={{
          label: props.review.revisit ? (
            <Trans>Back to the review list</Trans>
          ) : (
            <Trans>Back to the game log</Trans>
          ),
          onClick: props.review.onBackToLog,
        }}
        dataSet={{ testid: 'chess-puzzle-review-unavailable' }}
      />
      {props.review.unavailableAction}
    </>
  );
}

/**
 * Puzzle review, presentational: a stage that replays one logged puzzle on
 * its board, titled by how the attempt went, with the line to step through
 * under it. When it cannot (nothing picked, or the puzzle is not on this
 * device yet) it says why and leads back to the game log. The board
 * arrives as a slot from the container.
 */
export function PuzzleReviewScreenView(
  props: PuzzleReviewScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.status !== 'unselected'}
      fallback={
        <Empty
          scope="page"
          subject="puzzle"
          title={<Trans>No puzzle selected</Trans>}
          body={<Trans>Choose a puzzle from the list.</Trans>}
          action={{
            label: props.revisit ? (
              <Trans>Back to the review list</Trans>
            ) : (
              <Trans>Back to the game log</Trans>
            ),
            onClick: props.onBackToLog,
          }}
          dataSet={{ testid: 'chess-puzzle-review-unselected' }}
        />
      }
    >
      <AttemptHistory
        available={props.status === 'ready'}
        scope={props.nested ? 'statistics' : 'review'}
        outcome={props.outcome}
        rating={props.puzzleRating}
      >
        <Show
          when={props.status !== 'loading'}
          fallback={<Loading scope="page" />}
        >
          <Show
            when={props.status === 'ready'}
            fallback={<UnavailableReview review={props} />}
          >
            {props.board}
          </Show>
        </Show>
      </AttemptHistory>
    </Show>
  );
}

import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  PuzzleReviewAttr,
  SeekPuzzleReview,
  SelectReviewPuzzle,
} from '@product/game-puzzle-shared/puzzle-review-selection';
import { setupPuzzle } from '@product/game-puzzle-shared/puzzle-setup';
import { lineActions } from '@product/game-puzzle-shared/step';
import {
  DefineBackButton,
  DefineSpaceTitle,
} from '@product/spaces-client/spaces-nav-context';
import { useGameScreen } from '@product/spaces-client/use-game-screen';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@product/spaces-client/use-space-room-selector';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { useReviewPuzzleEntity } from './puzzle-feed-play-queries';
import { PuzzleReviewBoard } from './puzzle-review-board';
import {
  PuzzleReviewScreenView,
  type PuzzleReviewStatus,
} from './puzzle-review-screen-view';
import { PUZZLE_SCREEN } from './puzzle-screens';
import { PuzzleStatsReturnContext } from './puzzle-stats-return';
import { usePracticeProgress } from './use-practice-progress';
import { usePuzzleHistory } from './use-puzzle-history';
import type { PuzzleReviewCursor } from './use-puzzle-review-board';
import { useCanLeadSpacePuzzle } from './use-puzzle-space-role';

type PuzzleReviewBodyProps = {
  revisit?: boolean;
  canCompanion?: boolean;
  puzzleId: string;
  reviewCursor: PuzzleReviewCursor;
  /** The host already scrolls and pads the page (the personal stats route). */
  nested?: boolean;
  onBackToLog: () => void;
};
function useReviewedExercise(props: PuzzleReviewBodyProps) {
  const { client, game, gameId } = usePuzzleGame();
  const progress = usePracticeProgress(useMyId(), gameId);
  const [studying, setStudying] = createSignal(false);
  const entity = useReviewPuzzleEntity(() => props.puzzleId);
  const history = usePuzzleHistory();
  const entry = createMemo(
    () =>
      history.gameLog().find((e) => e.puzzleId === props.puzzleId) ??
      progress.retries().get(props.puzzleId)?.entry ??
      progress.saved().get(props.puzzleId) ??
      null
  );
  const hasPuzzle = () => entity.fen.length > 0 && entity.movesStr.length > 0;
  const status = (): PuzzleReviewStatus => {
    if (entity.isLoading || history.loading()) return 'loading';
    return hasPuzzle() ? 'ready' : 'unavailable';
  };
  const exercise = createMemo(() => {
    if (!client.Study || status() !== 'ready') return undefined;
    const line = lineActions(entity.movesStr);
    const start = setupPuzzle(game, entity.fen, line);
    if (start.kind !== 'ready' || line.length <= start.solveIdx)
      return undefined;
    return {
      position: start.displayPosition,
      actions: line.slice(start.solveIdx),
      title: t`Puzzle replay`,
      explanation: t`You found the continuation. Try another defense on the analysis board.`,
    };
  });
  return {
    studying,
    setStudying,
    client,
    exercise,
    entry,
    status,
    entity,
    progress,
  };
}

function PuzzleBookmark(
  props: Pick<ReturnType<typeof useReviewedExercise>, 'entry' | 'progress'>
): JSX.Element {
  return (
    <Show when={props.entry()} keyed>
      {(played) => (
        <Action
          scope="item"
          purpose="alternative"
          disabled={!props.progress.canSave()}
          label={
            props.progress.saveFailed()
              ? t`Retry save`
              : props.progress.saved().has(played.puzzleId)
                ? t`Remove bookmark`
                : t`Save puzzle`
          }
          run={() => {
            void props.progress.toggleSaved(played);
          }}
        />
      )}
    </Show>
  );
}

function ReviewActions(props: {
  review: ReturnType<typeof useReviewedExercise>;
}): JSX.Element {
  return (
    <>
      <PuzzleBookmark
        entry={props.review.entry}
        progress={props.review.progress}
      />
      <Show when={props.review.progress.practiceFailed()}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Practice not saved. Retry`}
          run={props.review.progress.retryPractice}
        />
      </Show>
      <Show when={props.review.exercise()}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Practice again`}
          run={() => props.review.setStudying(true)}
        />
      </Show>
    </>
  );
}

export function PuzzleReviewBody(props: PuzzleReviewBodyProps): JSX.Element {
  const review = useReviewedExercise(props);
  const {
    studying,
    setStudying,
    client,
    exercise,
    entry,
    status,
    entity,
    progress,
  } = review;
  return (
    <Show
      when={studying() && exercise() && client.Study}
      keyed
      fallback={
        <PuzzleReviewScreenView
          revisit={props.revisit}
          status={status()}
          outcome={entry()?.outcome ?? null}
          puzzleRating={entity.rating}
          nested={props.nested}
          unavailableAction={
            <Show when={progress.saved().has(props.puzzleId)}>
              <PuzzleBookmark entry={entry} progress={progress} />
            </Show>
          }
          onBackToLog={props.onBackToLog}
          board={
            <PuzzleReviewBoard
              companionId={
                props.canCompanion || props.nested ? props.puzzleId : undefined
              }
              scope={props.nested ? 'statistics' : 'review'}
              actions={<ReviewActions review={review} />}
              initialPosition={entity.fen}
              moves={entity.movesStr}
              reviewCursor={props.reviewCursor}
            />
          }
        />
      }
    >
      {(Study) => (
        <Show when={exercise()} keyed>
          {(line) => {
            const onSolved = progress.forAttempt(untrack(entry));
            return (
              <Study
                exercises={[{ ...line, onSolved }]}
                onExit={() => setStudying(false)}
              />
            );
          }}
        </Show>
      )}
    </Show>
  );
}

/** Reviewing puzzles already solved or missed, one at a time. */
export function PuzzleReviewScreen(): JSX.Element {
  const dispatch = useSpaceRoomDispatch();
  const gameScreen = useGameScreen();
  const leads = useCanLeadSpacePuzzle();
  const source = PuzzleStatsReturnContext.useOptional()?.place?.screen;
  const revisit = source === 'revisit' || source === 'saved';
  const session = useSpaceSessionStatus();
  const puzzleId = useSpaceRoomSelector(
    PuzzleReviewAttr.selectedReviewPuzzleId.from
  );
  const reviewCursor: PuzzleReviewCursor = {
    solveIdx: useSpaceRoomSelector(
      PuzzleReviewAttr.selectedReviewSolveIdx.from
    ),
    seek: (solveIdx) => {
      if (leads()) dispatch(SeekPuzzleReview({ solveIdx }));
    },
  };

  const backToStats = (): void => {
    if (leads()) dispatch(SelectReviewPuzzle({ puzzleId: null, solveIdx: 0 }));
    gameScreen.show(PUZZLE_SCREEN.stats);
  };

  return (
    <Section purpose="timeline">
      <DefineBackButton
        onPress={backToStats}
        label={
          source === 'saved'
            ? t`Saved puzzles`
            : revisit
              ? t`Puzzles to revisit`
              : t`Puzzle stats`
        }
      />
      <DefineSpaceTitle title={t`Puzzle review`} />
      <Show
        when={puzzleId()}
        keyed
        fallback={
          <PuzzleReviewScreenView
            revisit={revisit}
            status="unselected"
            puzzleRating={0}
            onBackToLog={backToStats}
          />
        }
      >
        {(id) => (
          <PuzzleReviewBody
            revisit={revisit}
            canCompanion={leads() && !session?.readOnly}
            puzzleId={id}
            reviewCursor={reviewCursor}
            onBackToLog={backToStats}
          />
        )}
      </Show>
    </Section>
  );
}

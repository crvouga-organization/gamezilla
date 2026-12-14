import { Handles } from '@libs/test-ids-shared-ts/handles';
import { registerFeedbackContext } from '@pkgs/feedback-shared-ts/context';
import { StudyPosition } from '@pkgs/game-coach-client-ts/review';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, onCleanup, Show } from 'solid-js';
import type { PuzzleBoardMarks } from './puzzle-client';
import { usePuzzleGame } from './puzzle-game-context';
import { PuzzleMoveHistory } from './puzzle-move-history';
import { PuzzleReviewTest } from './puzzle-review-test';
import { usePuzzleMoveWriting } from './use-puzzle-notation';
import type {
  PuzzleReviewBoardModel,
  PuzzleReviewCursor,
} from './use-puzzle-review-board';
import { usePuzzleReviewBoard } from './use-puzzle-review-board';

const NO_MARKS: PuzzleBoardMarks = { wrong: null, hint: null, solution: null };

const ignoreAction = (): void => {};

function ReviewBoardSurface(props: {
  model: PuzzleReviewBoardModel;
}): JSX.Element {
  const { client } = usePuzzleGame();
  const Board = dynamicComponent(() => client.Board);
  const model = props.model;
  return (
    <Show when={model.ready()} fallback={<Loading scope="page" />}>
      <Board
        onBrowse={client.supportsMoveBrowsing ? model.onNavigate : undefined}
        mode="review"
        testId="chess-puzzle-review-board"
        position={model.displayPosition()}
        orientation={model.orientation()}
        interactive={false}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        syncKey={model.solveIdx()}
        progression={model.progression()}
        marks={NO_MARKS}
        suggestions={[]}
        onAction={ignoreAction}
      />
    </Show>
  );
}

type ReviewedPuzzle = { readonly fen: string; readonly moves: string };

/** A review is of one puzzle: another puzzle is another board. */
export function PuzzleReviewBoard(props: {
  fen: string;
  moves: string;
  reviewCursor: PuzzleReviewCursor;
  scope: 'statistics' | 'review';
  actions?: JSX.Element;
}): JSX.Element {
  const puzzle = createMemo(
    (): ReviewedPuzzle => ({ fen: props.fen, moves: props.moves }),
    { equals: (a, b) => a.fen === b.fen && a.moves === b.moves }
  );
  return (
    <Show when={puzzle()} keyed>
      {(reviewed) => (
        <PuzzleReview
          scope={props.scope}
          actions={props.actions}
          puzzle={reviewed}
          reviewCursor={props.reviewCursor}
        />
      )}
    </Show>
  );
}

function ReviewFooter(props: {
  model: ReturnType<typeof usePuzzleReviewBoard>;
  writing: ReturnType<typeof usePuzzleMoveWriting>;
}): JSX.Element {
  const { model, writing } = props;
  return (
    <>
      <PuzzleMoveHistory
        plies={model.plies()}
        selectedSolveIdx={model.solveIdx()}
        interactive={model.ready()}
        writing={writing}
        onSeek={model.onSeek}
        nav={{
          canGoBack: model.canGoBack(),
          canGoForward: model.canGoForward(),
          onNavigate: model.onNavigate,
        }}
      />
      <PuzzleReviewTest
        solveIdx={model.solveIdx}
        lastSolveIdx={model.lastSolveIdx}
        animated={() => model.progression() === 'step'}
        notation={writing.notation}
        displayPosition={model.displayPosition}
      />
    </>
  );
}

function PuzzleReview(props: {
  puzzle: ReviewedPuzzle;
  reviewCursor: PuzzleReviewCursor;
  scope: 'statistics' | 'review';
  actions?: JSX.Element;
}): JSX.Element {
  const { fen, moves } = props.puzzle;
  const model = usePuzzleReviewBoard(fen, moves, props.reviewCursor);
  const writing = usePuzzleMoveWriting();
  onCleanup(
    registerFeedbackContext({
      name: 'chess-puzzle-review',
      collect: () => ({
        initialPosition: fen,
        solutionMoves: moves,
        displayPosition: model.displayPosition(),
        solveIndex: model.solveIdx(),
        orientation: model.orientation(),
        animated: model.progression() === 'step',
        notation: writing.notation(),
      }),
    })
  );

  const { client } = usePuzzleGame();
  return (
    <StudyPosition
      ready={model.ready()}
      supportsMoveBrowsing={client.supportsMoveBrowsing === true}
      navigation={{
        canGoBack: model.canGoBack(),
        canGoForward: model.canGoForward(),
        onNavigate: model.onNavigate,
      }}
      scope={props.scope}
      actions={props.actions}
      testId={Handles.chessPuzzleBoardFrame}
      moves={<ReviewFooter model={model} writing={writing} />}
    >
      <ReviewBoardSurface model={model} />
    </StudyPosition>
  );
}

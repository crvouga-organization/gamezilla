import { Handles } from '@libs/test-ids-shared-ts/handles';
import { registerFeedbackContext } from '@pkgs/feedback-shared-ts/context';
import { Guidance } from '@pkgs/game-companion-client-ts/guidance';
import { StudyPosition } from '@pkgs/game-companion-client-ts/review';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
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

const ignoreAction = (): void => undefined;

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
  companionId: string | undefined;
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
          companionId={props.companionId}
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
        lineLength={model.lastSolveIdx()}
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

function ReviewQuestion(props: {
  id: string | undefined;
  model: PuzzleReviewBoardModel;
  format: (label: string) => string;
}): JSX.Element {
  const { t } = useLingui();
  const model = props.model;
  const phase = () =>
    !model.canGoBack() ? 'start' : model.canGoForward() ? 'step' : 'end';
  const question = () => {
    if (phase() === 'start')
      return t`What would you try first? Predict the move before stepping forward.`;
    const move = model.plies()[model.solveIdx() - 1];
    if (!move) return t`Step through the line. Which move made the difference?`;
    const label = props.format(move.label);
    if (phase() === 'end')
      return t`What made ${label} work? Step back and look for the setup.`;
    return t`What changed after ${label}? Predict the next move.`;
  };
  return (
    <Guidance
      purpose="question"
      message={question()}
      prompt={
        props.id && model.ready()
          ? {
              scope: 'puzzle-review',
              key: `${props.id}:${model.solveIdx()}`,
              query: { concept: 'puzzleReviewed', phase: phase() },
            }
          : undefined
      }
    />
  );
}

function PuzzleReview(props: {
  puzzle: ReviewedPuzzle;
  reviewCursor: PuzzleReviewCursor;
  scope: 'statistics' | 'review';
  companionId: string | undefined;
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
      companion={
        <ReviewQuestion
          id={props.companionId}
          model={model}
          format={writing.format}
        />
      }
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

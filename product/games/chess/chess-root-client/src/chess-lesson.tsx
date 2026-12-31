import { t } from '@lingui/core/macro';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import { actionSquares } from '@product/chess-game-shared/match-action';
import {
  type GameLesson,
  practiceBoard,
  type TurnLessonPlan,
  turnLessonSequence,
} from '@product/how-to-play-client/lesson';
import { chessCourse } from './chess-course';
import { ChessGameBoard } from './chess-game-presentation';

const rules = chessGameShared.turnGame.rules;

function squareFocusPrompt(
  action: string,
  fallback: () => string
): (square: string) => string {
  const guide = actionSquares(action);
  return (square: string) => {
    if (!guide) return fallback();
    return square === guide.from
      ? t`Now select ${guide.to} to finish the move.`
      : t`Start with the piece on ${guide.from}. Then move it to ${guide.to}.`;
  };
}

function guidedSequence(step: TurnLessonPlan) {
  const guides = step.turns.map((turn) => actionSquares(turn.action));
  const board = practiceBoard((props) => (
    <ChessGameBoard
      onBrowse={props.onBrowse}
      position={props.position}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      arrival={props.arrival}
      suggested={props.suggested}
      guide={props.showGuide ? (guides[props.moveCount] ?? null) : null}
      classroom
      onSelectionChange={props.onGuide}
    />
  ));
  return turnLessonSequence(rules, board, {
    ...step,
    focusPrompt: (square, _position, moveCount) => {
      const turn = step.turns[moveCount];
      if (!turn) return step.prompt();
      return squareFocusPrompt(turn.action, turn.prompt ?? step.prompt)(square);
    },
  });
}

const [first, second, ...remaining] = chessCourse;

export const chessLesson: GameLesson = [
  guidedSequence(first),
  guidedSequence(second),
  ...remaining.map(guidedSequence),
];

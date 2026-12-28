import { PuzzleFinish } from '@product/game-companion-client/puzzle-tasks';
import { Attempt } from '@product/game-companion-client/review';
import { useResultReveal } from '@product/game-ui-client/game-activity';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import type { PuzzleFeedStageScreenViewProps } from './puzzle-feed-play-screen-model';
import {
  finishedAfterFailing,
  PuzzleStatusLine,
  puzzleShowsResult,
} from './puzzle-status-line';

export type PuzzleBoardFrameProps = {
  readonly screenId: string;
  readonly view: PuzzleFeedStageScreenViewProps;
  /** On the title's line (what a finished puzzle did to the rating). */
  readonly standing?: JSX.Element;
  readonly positionNotice?: JSX.Element;
  /** The puzzle's state in one line, over the board under the companion. */
  readonly info?: JSX.Element;
  /** What is done about the puzzle, under the board. */
  readonly actions?: JSX.Element;
  /** The line played, and what follows it. */
  readonly timeline?: JSX.Element;
};

export function PuzzleBoardFrame(props: PuzzleBoardFrameProps): JSX.Element {
  const label = usePuzzleModeLabel();
  const settled = useResultReveal(() => props.view.status !== 'solving');
  const flashing = () =>
    props.view.status === 'solved' &&
    !finishedAfterFailing(props.view) &&
    !settled();
  return (
    <Attempt
      route={props.screenId}
      supportsMoveBrowsing={props.view.supportsMoveBrowsing}
      task={
        puzzleShowsResult(props.view)
          ? 'result'
          : props.view.status === 'wrong'
            ? 'correction'
            : 'attempt'
      }
      testId={Handles.puzzleFeedBoardFrame}
      board={(available) => (
        <PuzzleFinish flashing={flashing()}>
          {props.view.board?.(available)}
        </PuzzleFinish>
      )}
      title={label('puzzle-feed')}
      standing={props.standing}
      context={
        <>
          <PuzzleStatusLine attempt={props.view} />
          {props.positionNotice}
        </>
      }
      status={props.info}
      legend={props.view.legend}
      actions={props.actions}
      record={props.timeline}
    />
  );
}

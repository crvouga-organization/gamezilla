import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Attempt } from '@pkgs/game-companion-client-ts/review';
import {
  PuzzleFinish,
  useResultReveal,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';
import type { PuzzleStageScreenViewProps } from './puzzle-play-screen-model';
import { PuzzleStatusLine, puzzleShowsResult } from './puzzle-status-line';

export type PuzzleBoardFrameProps = {
  readonly screenId: string;
  readonly view: PuzzleStageScreenViewProps;
  /** Above the status line (a watcher's allowance). */
  readonly lead?: JSX.Element;
  readonly positionNotice?: JSX.Element;
  /** The puzzle's state in one line, over the board under the companion. */
  readonly info?: JSX.Element;
  /** What is done about the puzzle, under the board. */
  readonly actions?: JSX.Element;
  /** The line played, and what follows it. */
  readonly timeline?: JSX.Element;
};

export function PuzzleBoardFrame(props: PuzzleBoardFrameProps): JSX.Element {
  // Loading an already solved line must not start a new celebration.
  const settled = useResultReveal(() => props.view.status !== 'solving');
  const flashing = () => props.view.status === 'solved' && !settled();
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
      testId={Handles.chessPuzzleBoardFrame}
      board={(available) => (
        <PuzzleFinish value={flashing}>
          {props.view.board?.(available)}
        </PuzzleFinish>
      )}
      title={<Trans>Puzzles</Trans>}
      context={
        <>
          {props.lead}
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

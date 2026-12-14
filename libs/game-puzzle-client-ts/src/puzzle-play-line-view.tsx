import { PuzzleRecord } from '@pkgs/game-coach-client-ts/puzzle-tasks';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PlayedMoves, PuzzleMoveHistory } from './puzzle-move-history';
import type { PuzzleStageScreenViewProps } from './puzzle-play-screen-model';

import { puzzleShowsResult } from './puzzle-status-line';

export function PuzzleLineMoves(props: {
  readonly attempt: PuzzleStageScreenViewProps;
}): JSX.Element {
  return (
    <PuzzleRecord
      completedLine={
        <Show
          when={
            puzzleShowsResult(props.attempt) &&
            props.attempt.line.plies.length > 0
          }
        >
          <PlayedMoves line={props.attempt.line} />
        </Show>
      }
      moves={
        <PuzzleMoveHistory
          plies={props.attempt.line.plies}
          selectedSolveIdx={props.attempt.line.selectedSolveIdx}
          interactive={props.attempt.line.interactive}
          writing={props.attempt.line.writing}
          onSeek={props.attempt.line.onSeek}
          awaiting={props.attempt.line.awaiting}
          nav={props.attempt.line.nav}
        />
      }
    />
  );
}

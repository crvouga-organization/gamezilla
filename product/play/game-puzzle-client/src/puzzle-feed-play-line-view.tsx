import { PuzzleRecord } from '@product/game-companion-client/puzzle-tasks';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { PuzzleFeedStageScreenViewProps } from './puzzle-feed-play-screen-model';
import { PlayedMoves, PuzzleMoveHistory } from './puzzle-move-history';

export function PuzzleLineMoves(props: {
  readonly attempt: PuzzleFeedStageScreenViewProps;
}): JSX.Element {
  const line = createMemo(() =>
    props.attempt.spectator
      ? { ...props.attempt.line, awaiting: false }
      : props.attempt.line
  );
  return (
    <PuzzleRecord
      playedLine={
        <Show when={line().plies.length > 0}>
          <PlayedMoves line={line()} />
        </Show>
      }
      moves={
        <PuzzleMoveHistory
          plies={line().plies}
          selectedSolveIdx={line().selectedSolveIdx}
          interactive={line().interactive}
          writing={line().writing}
          onSeek={line().onSeek}
          awaiting={line().awaiting}
          nav={line().nav}
        />
      }
    />
  );
}

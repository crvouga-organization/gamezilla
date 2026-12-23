import type { PuzzleHistoryPly } from '@product/game-puzzle-shared/move-history';
import {
  PuzzleLine,
  type PuzzleMoveNavProps,
} from '@platform/game-companion-client/review';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { HistoryPlyCluster } from './puzzle-move-history-ply';
import type { PuzzleMoveWriting } from './use-puzzle-notation';

export type PuzzleMoveHistoryProps = {
  plies: readonly PuzzleHistoryPly[];
  lineLength?: number;
  selectedSolveIdx: number;
  interactive: boolean;
  onSeek: (solveIdx: number) => void;
  /** §7 jump-to-start / jump-to-end (and step controls on review). */
  nav: PuzzleMoveNavProps;
  writing: PuzzleMoveWriting;
  awaiting?: boolean | undefined;
};

function MoveHistoryPlies(props: {
  readonly record: PuzzleMoveHistoryProps;
}): JSX.Element {
  return (
    <For each={props.record.plies}>
      {(ply) => (
        <HistoryPlyCluster
          ply={ply}
          selectedSolveIdx={props.record.selectedSolveIdx}
          interactive={props.record.interactive}
          writing={props.record.writing}
          onSeek={props.record.onSeek}
        />
      )}
    </For>
  );
}

export function PuzzleMoveHistory(props: PuzzleMoveHistoryProps): JSX.Element {
  return (
    <PuzzleLine
      activity="review"
      length={props.lineLength ?? props.plies.length}
      awaiting={props.awaiting === true}
      nav={props.nav}
    >
      <MoveHistoryPlies record={props} />
    </PuzzleLine>
  );
}

export function PlayedMoves(props: {
  line: PuzzleMoveHistoryProps;
}): JSX.Element {
  return (
    <PuzzleLine
      activity="solve"
      length={props.line.plies.length}
      awaiting={props.line.awaiting === true}
    >
      <MoveHistoryPlies record={props.line} />
    </PuzzleLine>
  );
}

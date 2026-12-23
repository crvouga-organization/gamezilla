import type { PuzzleHistoryPly } from '@libs/game-puzzle-shared-ts/move-history';
import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Notation, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PUZZLE_TEST_ENABLED } from './puzzle-test-enabled';
import type { PuzzleMoveWriting } from './use-puzzle-notation';

type HistoryPlyChipProps = {
  ply: PuzzleHistoryPly;
  prefix: string | null;
  selected: boolean;
  interactive: boolean;
  writing: PuzzleMoveWriting;
  onSeek: (solveIdx: number) => void;
};

function MoveNumberLabel(props: { label: string }): JSX.Element {
  return <Phrase purpose="sequence">{`${props.label}\u00a0`}</Phrase>;
}

function HistoryPlyChip(props: HistoryPlyChipProps): JSX.Element {
  const handlePress = (): void => {
    if (props.selected) return;
    props.onSeek(props.ply.solveIdxAfter);
  };
  return (
    <Activate
      intent="review-move"
      testId={`chess-puzzle-move-ply-${props.ply.plyIndex}`}
      disabled={!props.interactive}
      run={handlePress}
      selected={props.selected}
      name={
        props.prefix === null
          ? props.ply.label
          : `${props.prefix} ${props.ply.label}`
      }
    >
      <Section purpose="move" current={props.selected}>
        <Show when={props.prefix ?? undefined}>
          {(prefix) => <MoveNumberLabel label={prefix()} />}
        </Show>
        <Notation current={props.selected}>
          {props.writing.format(props.ply.label)}
        </Notation>
      </Section>
    </Activate>
  );
}

function SelectedPlyProbe(props: {
  ply: PuzzleHistoryPly;
  selected: boolean;
}): JSX.Element {
  return (
    <Show when={PUZZLE_TEST_ENABLED && props.selected}>
      <Supplement purpose="diagnostic" testId="chess-puzzle-move-ply-selected">
        {`${props.ply.plyIndex}|${props.ply.label}`}
      </Supplement>
    </Show>
  );
}

export function HistoryPlyCluster(props: {
  ply: PuzzleHistoryPly;
  selectedSolveIdx: number;
  interactive: boolean;
  writing: PuzzleMoveWriting;
  onSeek: (solveIdx: number) => void;
}): JSX.Element {
  const prefix = () =>
    props.writing.moveNumber(props.ply.before, props.ply.plyIndex);
  return (
    <Section purpose="attribute">
      <HistoryPlyChip
        ply={props.ply}
        prefix={prefix()}
        selected={props.ply.solveIdxAfter === props.selectedSolveIdx}
        interactive={props.interactive}
        writing={props.writing}
        onSeek={props.onSeek}
      />
      <SelectedPlyProbe
        ply={props.ply}
        selected={props.ply.solveIdxAfter === props.selectedSolveIdx}
      />
    </Section>
  );
}

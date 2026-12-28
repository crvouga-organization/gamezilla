import { Trans } from '@platform/lingui-solid-client/macro';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { PackPuzzle } from './pack-contents';
import { PuzzlePackItem } from './puzzle-pack-item';
import type { usePuzzlePackEdit } from './use-content-pack-edit';

type Tools = ReturnType<typeof usePuzzlePackEdit>;

/** The pack's puzzles, numbered in order, each moving one place at a time. */
export function PuzzlePackItems(props: {
  puzzles: readonly PackPuzzle[];
  tools: Tools;
  disabled: boolean;
  onRemove: (id: string) => void;
}): JSX.Element {
  const up = (id: string, index: number): void => {
    const beforeId = props.puzzles[index - 1]?.id;
    if (beforeId !== undefined)
      props.tools.execute({ kind: 'move', puzzleId: id, beforeId });
  };
  const down = (id: string, index: number): void => {
    const next = props.puzzles[index + 1]?.id;
    if (next !== undefined)
      props.tools.execute({ kind: 'move', puzzleId: next, beforeId: id });
  };
  return (
    <For keyed={false} each={props.puzzles}>
      {(puzzle, index) => (
        <PuzzlePackItem
          puzzle={puzzle()}
          position={index + 1}
          first={index === 0}
          last={index === props.puzzles.length - 1}
          disabled={props.disabled || props.tools.change.loading()}
          onUp={() => up(puzzle().id, index)}
          onDown={() => down(puzzle().id, index)}
          onRemove={() => props.onRemove(puzzle().id)}
        />
      )}
    </For>
  );
}

/** Taking a puzzle out of the working pack asks first. */
export function PuzzlePackRemoval(props: {
  puzzleId: string | null;
  title?: string;
  tools: Pick<Tools, 'run'>;
  onClose: () => void;
}): JSX.Element {
  const removePuzzle = async (): Promise<void> => {
    const id = props.puzzleId;
    if (id !== null) await props.tools.run({ kind: 'remove', puzzleId: id });
  };
  return (
    <Change
      consequence="destructive"
      visible={props.puzzleId !== null}
      onClose={() => props.onClose()}
      title={
        props.title?.trim() ? (
          <Trans>Remove “{props.title.trim()}” from the pack?</Trans>
        ) : (
          <Trans>Remove this puzzle from the pack?</Trans>
        )
      }
      message={
        <Trans>
          This only changes the working pack. The puzzle and published pack
          editions stay as they are.
        </Trans>
      }
      submitLabel={<Trans>Remove from pack</Trans>}
      successTitle={<Trans>Puzzle removed from the working pack</Trans>}
      errorTitle={<Trans>Couldn't remove this puzzle</Trans>}
      errorBody={
        <Trans>
          It's still in the pack. Check your connection and try again.
        </Trans>
      }
      operation={removePuzzle}
    />
  );
}

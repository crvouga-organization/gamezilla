import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { type GameTileMotif, useGameMotif } from '../game-tile/index';

function useControls() {
  const { t } = useLingui();
  return {
    checkered: () =>
      t`Select a piece, then its destination. Use the arrow keys to move, Enter to select and Escape to cancel.`,
    discs: () =>
      t`Choose a column to drop a disc. Connect four horizontally, vertically or diagonally.`,
    fleet: () =>
      t`Choose a square on the targeting grid to fire. Switch to Your fleet to see incoming shots.`,
    cards: () =>
      t`Select cards to pass, then confirm. During a trick, follow the leading suit if you can.`,
    walls: () =>
      t`Select a reachable square to move. Select a gap to preview a wall, then confirm with Place wall.`,
    letters: () =>
      t`Choose a tile, then a square. Drag a tile to reposition it or select its rack slot to take it back.`,
    crates: () =>
      t`Tap a square to walk or a crate to push. Drag a crate to plan a push. Swipe or use the arrow keys to step.`,
    paths: () =>
      t`Drag from a number to trace a path. Tap a number to clear it. Use Enter to start or finish and the arrow keys to trace.`,
    court: () =>
      t`Drag up or down to move your paddle. On a shared court, use your half or use W and S on the left and the arrow keys on the right.`,
    trails: () =>
      t`Swipe to steer. On a keyboard, focus the arena and use the arrow keys or WASD. Select a rider to follow or release.`,
  } satisfies Record<GameTileMotif, () => string>;
}

export function BoardHelp(props: {
  objective?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const motif = useGameMotif();
  const controls = useControls();
  return (
    <Show when={Boolean(props.objective?.trim()) || motif() !== undefined}>
      <Details purpose="help" title={t`How to play`} toggleTestId="board-help">
        <Show when={props.objective?.trim()}>
          {(goal) => <Narrative purpose="body">{goal()}</Narrative>}
        </Show>
        <Show when={motif()}>
          {(game) => <Narrative purpose="body">{controls[game()]()}</Narrative>}
        </Show>
      </Details>
    </Show>
  );
}

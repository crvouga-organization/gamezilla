import { useTimers } from '@platform/clock-client/solid';
import {
  CellGridBoard,
  type CellGridBoardProps,
} from '@platform/game-board-ui-client/cell-grid-board';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { createEffect } from 'solid-js';
import { bindGrid } from './bind';
import type { ShipDrag } from './contact';
import styles from './surface.module.css';

type GridProps = CellGridBoardProps & {
  onHold?: ((cell: string) => boolean) | undefined;
  cancelAim?: (() => void) | undefined;
  pickup?: ((cell: string) => ShipDrag | undefined) | undefined;
};
/**
 * A Battleship board that pans and zooms, and can hold a cell or drag a ship
 * across it.
 */
export function BattleshipNavigableGrid(props: GridProps) {
  let root: HTMLElement | undefined;
  const timers = useTimers();
  createEffect(
    () => ((props.pickup ?? props.onActivate) ? { hold: props.onHold } : null),
    (active) => {
      if (!active || !root) return;
      return bindGrid(root, {
        timers,
        hold: active.hold,
        cancelAim: () => props.cancelAim?.(),
        pickup: (cell) => props.pickup?.(cell),
      });
    }
  );
  return (
    <div
      class={styles['shell']}
      data-fill={String(!!props.fill)}
      style={{ '--columns': props.columnLabels.length }}
      {...dataAttrs({ component: 'BattleshipNavigableGrid' })}
      data-placement={props.pickup ? 'true' : undefined}
      ref={(element) => {
        root = element;
      }}
    >
      <CellGridBoard {...props} />
    </div>
  );
}

import { sokobanSymbols } from '@platform/game-ui-client/game-tile/puzzle-art';
import type { JSX } from '@solidjs/web';
import styles from './warehouse.module.css';

export function symbol(draw: () => JSX.Element) {
  return function WarehouseSymbol(): JSX.Element {
    return (
      <svg class={styles['piece']} viewBox="0 0 40 40" aria-hidden="true">
        {draw()}
      </svg>
    );
  };
}

const cargo = symbol(sokobanSymbols.Freight);

const trappedCargo = symbol(() => (
  <g data-deadlocked="true">
    <sokobanSymbols.Freight />
    <circle
      cx="30"
      cy="10"
      r="8.5"
      fill="var(--ui-color-destructive)"
      stroke="var(--ui-color-game-sokoban-canvas)"
      stroke-width="2"
    />
    <path
      d="M26.5 6.5l7 7M33.5 6.5l-7 7"
      stroke="var(--ui-color-game-sokoban-canvas)"
      stroke-width="2.4"
      stroke-linecap="round"
    />
  </g>
));

export const warehouseArt = {
  actor: symbol(sokobanSymbols.Porter),
  object: cargo,
  settled: cargo,
  trapped: trappedCargo,
  goal: symbol(sokobanSymbols.Dock),
};

import { sokobanSymbols } from '@pkgs/game-ui-client-ts/game-tile/puzzle-art';
import { Show } from 'solid-js';
import { symbol, warehouseArt } from './piece';
import { centerArt, roomArt } from './room-piece';
import styles from './warehouse.module.css';

const mint = 'var(--ui-color-game-sokoban-two)';
const ink = 'var(--ui-color-game-sokoban-ink)';
const slate = 'var(--ui-color-game-sokoban-canvas)';
const amber = 'var(--ui-color-game-sokoban-one)';

function robot(second: boolean, active: boolean) {
  return symbol(() => (
    <g data-partner={second ? 'two' : 'one'} data-pilot={String(active)}>
      <sokobanSymbols.Porter />
      <path
        fill={second ? mint : amber}
        stroke={slate}
        stroke-width="1.5"
        d="M23 1h15v15H23z"
      />
      <path
        fill="none"
        stroke={slate}
        stroke-width="2.6"
        d={second ? 'M27 6q0-3 4-2 5 1 1 5l-4 3h7' : 'M28 7l3-3v9'}
      />
    </g>
  ));
}
function cargo(ice: boolean) {
  return symbol(() => (
    <g data-load={ice ? 'ice' : 'heavy'}>
      <sokobanSymbols.Freight />
      <path
        data-brace=""
        fill="none"
        stroke={ice ? mint : amber}
        stroke-width="3.2"
        stroke-linecap="round"
        d={
          ice
            ? 'M20 9v22M10 15l20 10M10 25l20-10M16 12l4 3 4-3M16 28l4-3 4 3'
            : 'M10 20h20M10 16v8M15 12v16M25 12v16M30 16v8'
        }
      />
    </g>
  ));
}
function portal(second: boolean, active = false) {
  return symbol(() => (
    <g stroke={second ? amber : mint} stroke-width="3" fill="none">
      <Show when={active}>
        <g class={styles['warp']}>
          <circle
            cx="20"
            cy="20"
            r="18"
            stroke-width="2"
            stroke-dasharray="5 3"
          />
          <circle
            cx="20"
            cy="20"
            r="14"
            fill={second ? amber : mint}
            fill-opacity=".3"
            stroke="none"
          />
        </g>
      </Show>
      <ellipse cx="20" cy="20" rx="12" ry="17" transform="rotate(28 20 20)" />
      <path
        d={second ? 'M17 22l5-9m-3 14 5-9' : 'M16 26l8-12'}
        stroke-width="4"
      />
    </g>
  ));
}
function arrow(angle: number) {
  return symbol(() => (
    <path
      transform={`rotate(${angle} 20 20)`}
      fill={mint}
      d="M5 16h16V8l14 12-14 12v-8H5z"
    />
  ));
}
function markedCargo(triangle: boolean, filled: boolean) {
  const color = triangle ? amber : mint;
  return symbol(() => (
    <g>
      <Show when={filled}>
        <rect
          x="3"
          y="3"
          width="34"
          height="34"
          rx="6"
          fill={color}
          stroke={slate}
          stroke-width="2"
        />
      </Show>
      <path
        stroke={filled ? slate : color}
        fill="none"
        stroke-width="3"
        d={triangle ? 'M20 9L31 29H9Z' : 'M20 7L32 20 20 33 8 20Z'}
      />
    </g>
  ));
}
function terrain(path: string, color: string) {
  return symbol(() => (
    <path
      stroke={color}
      stroke-width="3"
      stroke-linejoin="round"
      fill="none"
      d={path}
    />
  ));
}
export const relayArt = {
  O: roomArt(0),
  o: centerArt(0),
  P: roomArt(1),
  p: centerArt(1),
  '>': arrow(0),
  '<': arrow(180),
  '^': arrow(270),
  v: arrow(90),
  R: markedCargo(true, true),
  B: markedCargo(false, true),
  r: markedCargo(true, false),
  b: markedCargo(false, false),
  '=': terrain('M4 26L26 4M9 33L33 9M16 36L36 16', mint),
  '%': terrain('M16 1L24 13 13 20 24 29 17 39M15 21L5 22', amber),
  pit: symbol(() => (
    <rect x="2" y="2" width="36" height="36" rx="8" fill={slate} />
  )),
  T: terrain('M8 20a12 12 0 1 0 24 0a12 12 0 1 0 -24 0M15 20h10', amber),
  active: terrain(
    'M8 20a12 12 0 1 0 24 0a12 12 0 1 0 -24 0M14 20l4 5 9-10',
    mint
  ),
  G: terrain('M5 4h30v32H5zM5 4l30 32M35 4L5 36', amber),
  '1': robot(false, false),
  '2': robot(true, false),
  self1: robot(false, true),
  self2: robot(true, true),
  $: warehouseArt.object,
  '.': warehouseArt.goal,
  H: cargo(false),
  '~': cargo(true),
  '0': portal(false),
  '9': portal(true),
  warp0: portal(false, true),
  warp9: portal(true, true),
  '!': symbol(() => (
    <g fill={amber}>
      <rect x="5" y="26" width="30" height="6" rx="2" />
      <path d="M16 6h8v8h6L20 24 10 14h6z" />
    </g>
  )),
  '|': symbol(() => (
    <path
      fill="none"
      stroke={amber}
      stroke-width="5"
      d="M4 6h32M4 34h32M10 6v28M20 6v28M30 6v28"
    />
  )),
  open: symbol(() => (
    <path fill="none" stroke={mint} stroke-width="4" d="M4 5h32M4 35h32" />
  )),
  k: symbol(() => (
    <g fill="none" stroke={amber} stroke-width="5">
      <circle cx="14" cy="14" r="8" />
      <path d="M20 20l14 14m-8-8 5-5m0 10 5-5" />
    </g>
  )),
  D: symbol(() => (
    <g>
      <path
        stroke={ink}
        stroke-width="4"
        fill="none"
        d="M12 18v-5a8 8 0 0 1 16 0v5"
      />
      <rect fill={amber} x="6" y="16" width="28" height="20" rx="4" />
      <path stroke={slate} stroke-width="5" d="M20 22v8" />
    </g>
  )),
};

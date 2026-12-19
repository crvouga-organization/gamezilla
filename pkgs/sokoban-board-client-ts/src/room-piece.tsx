import { For } from 'solid-js';
import { symbol } from './piece';
import styles from './warehouse.module.css';

const colors = [
  'var(--ui-color-game-sokoban-one)',
  'var(--ui-color-game-sokoban-two)',
];
type Floor = { floor: string; width: number };
type Position = {
  bots: readonly number[];
  boxes: readonly number[];
  rooms?: readonly number[] | undefined;
};
function cellColor(board: Floor, frame: Position, at: number) {
  const robot = frame.bots.indexOf(at);
  if (robot >= 0) return colors[robot];
  if (frame.boxes.includes(at)) return 'var(--ui-color-game-sokoban-ink)';
  if (frame.rooms?.includes(at)) return colors[1];
  return board.floor[at] === '#'
    ? 'var(--ui-color-game-sokoban-canvas)'
    : 'none';
}
export function roomArt(index: number, board?: Floor, frame?: Position) {
  const center = board?.floor.indexOf(index === 0 ? 'o' : 'p') ?? -1;
  const cells = Array.from(
    { length: 9 },
    (_, i) =>
      center + (i % 3) - 1 + (Math.floor(i / 3) - 1) * (board?.width ?? 0)
  );
  return symbol(() => (
    <g>
      <path
        d="M3 14V3H37V14M3 26V37H37V26"
        stroke={colors[index]}
        stroke-width="4"
        fill="none"
      />
      <For each={cells}>
        {(at, i) => (
          <rect
            x={7 + (i() % 3) * 9}
            y={7 + Math.floor(i() / 3) * 9}
            width="7"
            height="7"
            rx="1"
            stroke={colors[index]}
            stroke-width=".6"
            fill={board && frame ? cellColor(board, frame, at) : 'none'}
          />
        )}
      </For>
    </g>
  ));
}
export function centerArt(index: number) {
  return symbol(() => (
    <g class={styles['roomCenter']}>
      <path
        d="M4 13V4H13M27 4H36V13M36 27V36H27M13 36H4V27"
        stroke={colors[index]}
        stroke-width="3"
        fill="none"
      />
    </g>
  ));
}

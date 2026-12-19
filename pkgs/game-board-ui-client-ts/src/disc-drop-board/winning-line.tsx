import type { JSX } from '@solidjs/web';
import styles from './disc-drop-board.module.css';

type Win = {
  winning: readonly number[];
  rows: number;
  columns: number;
  connect?: number | undefined;
};

function winningPath({ winning, rows, columns, connect = 4 }: Win): string {
  const cells = new Set(winning);
  const segments: string[] = [];
  const span = connect - 1;
  const offsets = Array.from({ length: span }, (_, i) => i + 1);
  for (const index of winning) {
    const x = index % columns;
    const y = Math.floor(index / columns);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
    ] as const) {
      const end = x + span * dx;
      const top = y + span * dy;
      if (end >= columns || top < 0 || top >= rows) continue;
      const step = dx + dy * columns;
      if (offsets.every((n) => cells.has(index + n * step))) {
        segments.push(
          `M${x + 0.5} ${rows - y - 0.5}l${span * dx} ${-span * dy}`
        );
      }
    }
  }
  return segments.join(' ');
}

/** The decorative stroke drawn through the discs that won, scaled to the rack's columns and rows. */
export function WinningLine(props: Win): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      class={styles['line']}
      viewBox={`0 0 ${props.columns} ${props.rows}`}
      preserveAspectRatio="none"
    >
      <path
        d={winningPath(props)}
        pathLength="1"
        stroke-linecap="round"
        stroke="currentColor"
        stroke-width=".14"
        fill="none"
      />
    </svg>
  );
}

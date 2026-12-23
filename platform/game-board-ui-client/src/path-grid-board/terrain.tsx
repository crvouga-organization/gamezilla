import {
  PATH_ART,
  pathColor,
} from '@platform/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { PathGridBoardProps as Board } from '../path-grid-pointer';
import { center, type PathGateDir } from './geometry';
import styles from './path-grid-board.module.css';
import { wrapSeamMarks, wrapStep } from './wrap';

function wall(board: Board, [a, b]: readonly [number, number]): string {
  const jump = wrapStep(board, a, b);
  if (jump) {
    const start = center(board, a);
    const length = board.terrain?.hex ? 0.29 : 0.46;
    const vx = (jump.exit.x - start.x) * 2;
    const vy = (jump.exit.y - start.y) * 2;
    const dx = vy * length;
    const dy = -vx * length;
    return [
      `M${jump.exit.x - dx} ${jump.exit.y - dy}L${jump.exit.x + dx} ${jump.exit.y + dy}`,
      `M${jump.entry.x - dx} ${jump.entry.y - dy}L${jump.entry.x + dx} ${jump.entry.y + dy}`,
    ].join('');
  }
  const start = center(board, a),
    end = center(board, b);
  const x = (start.x + end.x) / 2,
    y = (start.y + end.y) / 2;
  const length = board.terrain?.hex ? 0.29 : 0.46;
  const dx = (end.y - start.y) * length,
    dy = (start.x - end.x) * length;
  return `M${x - dx} ${y - dy}L${x + dx} ${y + dy}`;
}

function bridgeTracks(board: Board, cell: number) {
  const at = center(board, cell);
  return board.lines.flatMap((line) => {
    const index = line.cells.indexOf(cell);
    const prev = line.cells[index - 1];
    if (line.ghost || prev === undefined) return [];
    const jump = wrapStep(board, prev, cell);
    const dx = jump
      ? (jump.entry.x - at.x) * 0.88
      : (center(board, prev).x - at.x) * 0.44;
    const dy = jump
      ? (jump.entry.y - at.y) * 0.88
      : (center(board, prev).y - at.y) * 0.44;
    const through = index < line.cells.length - 1;
    return [
      {
        tone: line.tone,
        d: `M${dx} ${dy}L${through ? -dx : 0} ${through ? -dy : 0}`,
      },
    ];
  });
}

function translate(board: Board, cell: number): string {
  const p = center(board, cell);
  return `translate(${p.x} ${p.y})`;
}

const GATE_ANGLES: Readonly<Record<PathGateDir, number>> = {
  e: 0,
  s: 90,
  w: 180,
  n: -90,
};

function gateTone(board: Board, cell: number): string | undefined {
  const path = board.lines.find(
    (line) => !line.ghost && line.cells.includes(cell)
  );
  return path ? pathColor(path.tone) : undefined;
}

function gateTransform(board: Board, cell: number, dir: PathGateDir): string {
  const p = center(board, cell);
  return `translate(${p.x} ${p.y}) rotate(${GATE_ANGLES[dir]})`;
}

function GateMarks(props: { board: Board }): JSX.Element {
  return (
    <For each={Array.from(props.board.terrain?.gates?.entries() ?? [])}>
      {([cell, dir]) => {
        const tone = () => gateTone(props.board, cell);
        return (
          <g
            data-gate={dir}
            data-gate-cell={cell}
            data-active={tone() ? 'true' : 'false'}
            transform={gateTransform(props.board, cell, dir)}
            style={tone() ? { '--gate-ink': tone() } : undefined}
          >
            <rect
              x="-30"
              y="-22"
              width="60"
              height="44"
              rx="12"
              class={styles['gate-frame']}
            />
            <path
              class={styles['gate-arrow']}
              d="M-12 -11L2 0L-12 11M4 -11L18 0L4 11"
            />
          </g>
        );
      }}
    </For>
  );
}
/** The board's walls, bridges, gates and warp seams, drawn in the path canvas's own coordinates. */
export function TerrainMarks(props: { board: Board }): JSX.Element {
  return (
    <>
      <For each={wrapSeamMarks(props.board)}>
        {(seam) => (
          <path
            class={styles['warp-seam']}
            data-warp-seam={seam.key}
            data-active={seam.tone ? 'true' : 'false'}
            d={seam.d}
            style={seam.tone ? { '--warp-seam-ink': seam.tone } : undefined}
          />
        )}
      </For>
      <For each={props.board.terrain?.walls}>
        {(link) => <path class={styles['wall']} d={wall(props.board, link)} />}
      </For>
      <GateMarks board={props.board} />
      <For each={Array.from(props.board.terrain?.bridges ?? [])}>
        {(cell) => (
          <g data-bridge={cell} transform={translate(props.board, cell)}>
            <circle r="39" class={styles['crossing']} />
            <path
              class={styles['lanes']}
              d={
                props.board.terrain?.hex
                  ? 'M-40 0H40M-20 -34.64L20 34.64M20 -34.64L-20 34.64'
                  : 'M-40 0H40M0 -40V40'
              }
            />
            <For each={bridgeTracks(props.board, cell)}>
              {(route) => (
                <>
                  <path
                    d={route.d}
                    stroke="var(--path-canvas)"
                    stroke-width={PATH_ART.width + 12}
                  />
                  <path
                    d={route.d}
                    stroke={pathColor(route.tone)}
                    stroke-width={PATH_ART.width}
                  />
                </>
              )}
            </For>
          </g>
        )}
      </For>
    </>
  );
}

/** The number of the portal pair on a square, tinted with the path that runs through it; nothing on any other square. */
export function PortalMark(props: { board: Board; cell: number }): JSX.Element {
  const ink = () => {
    const path = props.board.lines.find(
      (line) => !line.ghost && line.cells.includes(props.cell)
    );
    return path ? pathColor(path.tone) : undefined;
  };
  const number = () =>
    props.board.terrain?.portals.findIndex((link) =>
      link.includes(props.cell)
    ) ?? -1;
  return (
    <Show when={number() >= 0}>
      <span
        aria-hidden="true"
        class={styles['portal']}
        data-portal={number()}
        style={{ '--portal-ink': ink() }}
      >
        {portalName(number())}
      </span>
    </Show>
  );
}
/** A color-locked waypoint diamond on a square; fills when its matching path visits it. */
export function LockMark(props: { board: Board; cell: number }): JSX.Element {
  const lock = () => props.board.terrain?.locks?.get(props.cell);
  const filled = () => {
    const entry = lock();
    if (!entry) return false;
    return props.board.lines.some(
      (line) =>
        !line.ghost &&
        line.id === entry.pairId &&
        line.cells.includes(props.cell)
    );
  };
  return (
    <Show when={lock()}>
      {(entry) => (
        <span
          aria-hidden="true"
          class={styles['lock']}
          data-lock={entry().label}
          data-filled={String(filled())}
          style={{ '--lock-ink': pathColor(entry().tone) }}
        >
          <span class={styles['lock-label']}>
            {entry().label}
            <Show when={entry().ordinal}>
              {(ordinal) => <sup>{ordinal()}</sup>}
            </Show>
          </span>
        </span>
      )}
    </Show>
  );
}

export function portalName(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `P${index + 1}`;
}

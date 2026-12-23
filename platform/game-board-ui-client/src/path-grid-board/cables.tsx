import {
  PATH_ART,
  pathColor,
} from '@platform/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, extent, runs } from './geometry';
import { createStrokeRef } from './live-stroke';
import styles from './path-grid-board.module.css';
import { TerrainMarks } from './terrain';

function CableSegment(props: {
  line: PathGridLine;
  points: string;
}): JSX.Element {
  return (
    <Show
      when={!props.line.ghost}
      fallback={
        <polyline
          class={styles['ghost']}
          stroke={pathColor(props.line.tone)}
          data-ghost={props.line.id}
          points={props.points}
        />
      }
    >
      <polyline
        class={styles['line']}
        stroke-width={PATH_ART.width}
        data-path={props.line.id}
        data-tone={props.line.tone}
        data-connected={String(props.line.connected)}
        data-provisional={String(props.line.provisional === true)}
        points={props.points}
      />
      <Show
        when={
          props.line.provisional !== true &&
          props.line.stitch !== undefined &&
          props.points.includes(' ')
        }
      >
        <path
          class={styles['thread']}
          stroke-dasharray={PATH_ART.stitches[props.line.stitch ?? 0]}
          d={`M${props.points}`}
        />
      </Show>
    </Show>
  );
}

function NumberlinkCable(props: {
  line: PathGridLine;
  board: PathGridBoardProps;
}): JSX.Element {
  const strokeRef = createStrokeRef(props);
  const geometry = createMemo(() =>
    runs(props.board, props.line.cells, props.line.provisional)
  );
  const tip = createMemo(() => {
    const last = props.line.cells.at(-1);
    if (last === undefined || props.line.connected || props.line.ghost)
      return undefined;
    return center(props.board, last);
  });
  return (
    <g
      ref={strokeRef}
      data-tone={props.line.tone}
      data-stitch={props.line.stitch}
      style={{ '--path-color': pathColor(props.line.tone) }}
      data-provisional={String(props.line.provisional === true)}
    >
      <For each={geometry()} keyed={false}>
        {(point) => <CableSegment line={props.line} points={point()} />}
      </For>
      <Show when={tip() !== undefined}>
        <circle
          class={styles['tip']}
          data-loose-end={props.line.id}
          data-active={String(props.line.provisional === true)}
          cx={tip()?.x}
          cy={tip()?.y}
          r={props.line.provisional === true ? 26 : 18}
        />
      </Show>
    </g>
  );
}

function sameLines(
  a: readonly PathGridLine[],
  b: readonly PathGridLine[]
): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

/** Render each path cable on its own SVG layer, with severed ghost tails grouped on one live layer and terrain marks above them. */
export function PathLines(props: { board: PathGridBoardProps }): JSX.Element {
  const viewBox = createMemo(() => {
    const { width, height } = extent(props.board);
    return `0 0 ${width * 100} ${height * 100}`;
  });
  const cables = createMemo(
    () => props.board.lines.filter((line) => line.ghost !== true),
    { equals: sameLines }
  );
  const ghosts = createMemo(
    () => props.board.lines.filter((line) => line.ghost === true),
    { equals: sameLines }
  );
  return (
    <>
      <Show when={ghosts().length > 0}>
        <svg
          class={styles['lines']}
          data-layer="ghosts"
          data-live=""
          viewBox={viewBox()}
          aria-hidden="true"
        >
          <For keyed={(line) => line.id} each={ghosts()}>
            {(line) => <NumberlinkCable line={line()} board={props.board} />}
          </For>
        </svg>
      </Show>
      <For keyed={(line) => line.id} each={cables()}>
        {(line) => (
          <svg
            class={styles['lines']}
            data-layer="cables"
            visibility={line().reserved ? 'hidden' : undefined}
            data-live={line().provisional ? '' : undefined}
            viewBox={viewBox()}
            aria-hidden="true"
          >
            <NumberlinkCable line={line()} board={props.board} />
          </svg>
        )}
      </For>
      <svg
        class={styles['lines']}
        data-layer="terrain"
        viewBox={viewBox()}
        aria-hidden="true"
      >
        <TerrainMarks board={props.board} />
      </svg>
    </>
  );
}

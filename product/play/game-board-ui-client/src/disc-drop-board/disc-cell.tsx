import { assert } from '@platform/assert-shared/singleton';
import { createBoardArrival } from '@product/game-ui-client/game-board-stage/board-presentation';
import { DiscStamp } from '@product/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import styles from './disc-drop-board.module.css';
import type { DiscDropBoardProps } from './index';

/** One square of the disc rack: the disc resting there, its fall when it arrives, and the preview, winning and last-move marks. */
export function DiscCell(props: {
  board: DiscDropBoardProps;
  column: number;
  row: number;
  target: number | null;
}): JSX.Element {
  const index = () => props.row * props.board.columns + props.column;
  const disc = createMemo(() => props.board.cells[index()] ?? 0);
  const arrived = createBoardArrival(() => disc() !== 0);
  const distance = () => props.board.rows - props.row;
  const fallScale = () => {
    assert.positiveInteger(
      props.board.rows,
      'disc drop board rows must be a positive integer'
    );
    return Math.sqrt(distance() / props.board.rows);
  };
  const poppable = () =>
    (props.board.interactive || props.target === index()) &&
    props.board.popMode === true &&
    props.row === 0 &&
    props.board.poppableColumns?.includes(props.column) === true;
  return (
    <span
      class={styles['cell']}
      data-testid={`${props.board.testId}-cell-${index()}`}
      data-cell={index()}
      data-disc={disc()}
      data-arrived={(props.board.animated !== false && arrived()) || undefined}
      data-preview={String(props.target === index())}
      data-preview-disc={
        props.target === index() && !props.board.popMode
          ? props.board.active
          : 0
      }
      data-poppable={poppable() ? 'true' : undefined}
      data-winning={String(props.board.winning.includes(index()))}
      data-other-line={
        props.board.otherLine?.includes(index()) ? 'true' : undefined
      }
      data-last={String(props.board.lastCell === index() && disc() !== 0)}
      style={{
        '--disc-steps': distance(),
        '--disc-time': `calc(var(--ui-duration-slow) * ${fallScale()})`,
      }}
    >
      <span class={styles['disc']} aria-hidden="true">
        <Show when={disc() !== 0}>
          <svg viewBox="0 0 40 40" width="100%" height="100%">
            <title>{discMark(disc())}</title>
            <DiscStamp side={disc()} />
          </svg>
        </Show>
      </span>
    </span>
  );
}
function discMark(disc: number): string {
  return disc === 1 ? '●' : disc === 2 ? '◆' : '';
}

export function DropMarker(props: {
  board: DiscDropBoardProps;
  column: number;
  previewed: boolean;
}): JSX.Element {
  return (
    <span
      class={
        props.board.numbered
          ? `${styles['number']} text textCaption`
          : styles['drop']
      }
      data-column-number={props.board.numbered ? props.column + 1 : undefined}
      data-disc={props.previewed ? props.board.active : 0}
      aria-hidden="true"
    >
      <span>{props.column + 1}</span>
    </span>
  );
}

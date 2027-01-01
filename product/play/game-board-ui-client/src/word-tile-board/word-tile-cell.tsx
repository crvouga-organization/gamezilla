import { t } from '@lingui/core/macro';
import { type UiCuePort, useUiCue } from '@platform/ui-client/theme-context';
import { createBoardArrival } from '@product/game-ui-client/game-board-stage/board-presentation';
import paint from '@product/game-ui-client/game-tile/game-tile.module.css';
import type { JSX } from '@solidjs/web';
import { createMemo, createProjection, For, Show } from 'solid-js';
import type { WordTileBoardCell, WordTileBoardProps } from './index';
import styles from './word-tile-board.module.css';

type BoardCellProps = {
  board: WordTileBoardProps;
  cells: () => readonly WordTileBoardCell[];
  cue: UiCuePort;
  index: number;
  axis: boolean;
  focusable: boolean;
  enlarged: boolean;
  zoomHere: (() => void) | undefined;
  onFocusIndex: (index: number) => void;
  onKey: (event: KeyboardEvent, index: number) => void;
};

function activateCell(
  props: BoardCellProps,
  cell: WordTileBoardCell | undefined,
  target: HTMLButtonElement
): void {
  props.onFocusIndex(props.index);
  if (props.zoomHere) {
    target.focus({ preventScroll: true });
    props.zoomHere();
    return;
  }
  if (props.board.readOnly || !cell?.enabled) return;
  const id = cell.id;
  if (props.board.canActivate?.(id) !== false)
    props.cue(cell.state === 'tentative' ? 'cancel' : 'pick');
  props.board.onActivate?.(id);
}

function CellContent(props: {
  board: WordTileBoardProps;
  cell: () => WordTileBoardCell | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.cell()?.letter}
      fallback={
        <Show when={props.cell()?.square}>
          {(square) => (
            <span class={styles['square']} aria-hidden="true">
              {props.board.squareText(square())}
            </span>
          )}
        </Show>
      }
    >
      <span
        data-blank={props.cell()?.points === 0 ? 'true' : undefined}
        class={styles['letter']}
        aria-hidden="true"
      >
        {props.cell()?.letter}
      </span>{' '}
      <Show when={props.board.showPoints !== false}>
        <span class={styles['points']} aria-hidden="true">
          {props.cell()?.points ?? ''}
        </span>
      </Show>
    </Show>
  );
}

function BoardCellAxes(props: {
  board: WordTileBoardProps;
  index: number;
  enlarged: boolean;
}): JSX.Element {
  return (
    <>
      <Show
        when={
          !props.enlarged && props.index % props.board.columnLabels.length === 0
        }
      >
        <span class={styles['coordinate']} data-axis="row" aria-hidden="true">
          {
            props.board.rowLabels[
              Math.floor(props.index / props.board.columnLabels.length)
            ]
          }
        </span>
      </Show>
      <Show
        when={!props.enlarged && props.index < props.board.columnLabels.length}
      >
        <span
          class={styles['coordinate']}
          data-axis="column"
          aria-hidden="true"
        >
          {props.board.columnLabels[props.index]}
        </span>
      </Show>
    </>
  );
}

function createCellView(props: BoardCellProps) {
  const current = createMemo(() => props.cells()[props.index]);
  const cell = createMemo<WordTileBoardCell | undefined>((previous) => {
    const next = current();
    return previous?.state === 'empty' &&
      next?.state === 'empty' &&
      previous.label === next.label &&
      previous.square === next.square &&
      previous.id === next.id
      ? previous
      : next;
  });
  const arrived = createBoardArrival(
    () => cell()?.state === 'committed' || cell()?.state === 'recent'
  );
  const cursorDirection = () => {
    const cursor = props.board.cursor;
    return cursor !== undefined && cursor !== null && cursor.cell === cell()?.id
      ? cursor.direction
      : undefined;
  };
  const label = () =>
    props.zoomHere ? t`Zoom to ${cell()?.label ?? ''}` : cell()?.label;
  const enabled = () =>
    props.zoomHere !== undefined ||
    (!props.board.readOnly && current()?.enabled);
  return { current, cell, arrived, cursorDirection, label, enabled };
}

function BoardCell(props: BoardCellProps): JSX.Element {
  const { current, cell, arrived, cursorDirection, label, enabled } =
    createCellView(props);
  return (
    <span class={styles['tile']}>
      <button
        type="button"
        class={`${styles['cell']} ${paint['wordSquare']}`}
        data-index={props.index}
        data-cell={cell()?.id}
        data-companion-cell={cell()?.id}
        data-letter={cell()?.letter}
        data-testid={`${props.board.testId}-cell-${cell()?.id ?? ''}`}
        data-arrived={arrived() || undefined}
        data-state={cell()?.state ?? 'empty'}
        data-square={cell()?.square ?? 'none'}
        data-cursor={cursorDirection()}
        aria-label={label()}
        aria-disabled={enabled() ? 'false' : 'true'}
        tabindex={props.focusable ? 0 : -1}
        onFocus={() => props.onFocusIndex(props.index)}
        onKeyDown={(event) => props.onKey(event, props.index)}
        onClick={(event) => activateCell(props, current(), event.currentTarget)}
      >
        <CellContent board={props.board} cell={cell} />
      </button>
      <Show when={props.axis}>
        <BoardCellAxes
          board={props.board}
          index={props.index}
          enlarged={props.enlarged}
        />
      </Show>
    </span>
  );
}

function BoardColumns(props: {
  board: WordTileBoardProps;
  enlarged: boolean;
}): JSX.Element {
  return (
    <>
      <span class={styles['axis-corner']} aria-hidden="true" />
      <For each={props.board.columnLabels}>
        {(label) => (
          <span
            class={styles['axis']}
            data-axis={props.enlarged ? 'column' : undefined}
            aria-hidden="true"
          >
            {label}
          </span>
        )}
      </For>
    </>
  );
}

/** Coordinate headers and cells share one row-major keyboard index. */
export function BoardRows(props: {
  board: WordTileBoardProps;
  enlarged: boolean;
  zoomHere: (() => void) | undefined;
  cells: () => readonly WordTileBoardCell[];

  focusIndex: () => number;
  onFocusIndex: (index: number) => void;
  onKey: (event: KeyboardEvent, index: number) => void;
}): JSX.Element {
  const cue = useUiCue();
  const focused = createProjection<Record<number, boolean>>((draft) => {
    const index = props.focusIndex();
    for (const key of Object.keys(draft)) draft[Number(key)] = false;
    draft[index] = true;
  }, {});
  return (
    <>
      <BoardColumns board={props.board} enlarged={props.enlarged} />
      <For keyed={false} each={props.board.rowLabels}>
        {(label, row) => (
          <>
            <span
              class={styles['axis']}
              data-axis={props.enlarged ? 'row' : undefined}
              aria-hidden="true"
            >
              {label()}
            </span>
            <For keyed={false} each={props.board.columnLabels}>
              {(_, column) => {
                const index = () =>
                  row * props.board.columnLabels.length + column;
                return (
                  <BoardCell
                    board={props.board}
                    cells={props.cells}
                    cue={cue}
                    index={index()}
                    axis={row === 0 || column === 0}
                    focusable={focused[index()] === true}
                    enlarged={props.enlarged}
                    zoomHere={props.zoomHere}
                    onFocusIndex={props.onFocusIndex}
                    onKey={props.onKey}
                  />
                );
              }}
            </For>
          </>
        )}
      </For>
    </>
  );
}

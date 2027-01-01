import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { SdkButton } from '@platform/ui-client/button-parts';
import { SwapText } from '@platform/ui-client/text';
import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { BoardRefusal } from '@product/game-ui-client/game-board-stage';
import { useGameBoardPreview } from '@product/game-ui-client/game-board-stage/board-presentation';
import { rackPaint } from '@product/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js';
import {
  createColumnFocus,
  focusVisible,
  nextColumn,
  numberedColumn,
} from './column-focus';
import { DiscCell, DropMarker } from './disc-cell';
import styles from './disc-drop-board.module.css';
import { RackViewport } from './rack-gestures';
import { RackGuide } from './rack-guide';
import { WinningLine } from './winning-line';
export type DiscFocusRequest = {
  readonly column: number;
  readonly sequence: number;
};
export type DiscDropBoardProps = {
  readonly cells: readonly number[];
  readonly columns: number;
  readonly rows: number;
  readonly connect?: number | undefined;
  readonly active: number;
  readonly winning: readonly number[];
  readonly interactive: boolean;
  readonly focusRequest?: DiscFocusRequest | undefined;
  readonly popMode?: boolean | undefined;
  readonly poppableColumns?: readonly number[] | undefined;
  readonly lastCell?: number | undefined;
  readonly chosen?: number | null | undefined;
  /**
   * The turn requires two selections. Keep the guidance row in place
   * throughout so choosing a column cannot move its confirmation target.
   */
  readonly confirming?: boolean | undefined;
  /**
   * While the board waits for the person's drop and no column is aimed at,
   * every column with room shows a faint arrow in its top hole.
   */
  readonly dropMarkers?: boolean | undefined;
  /** Show one-based column numbers. A digit moves focus without playing. */
  readonly numbered?: boolean | undefined;
  /** An explicit companion recommendation on a read-only position. */
  readonly reviewColumn?: number | undefined;
  readonly animated?: boolean | undefined;
  readonly label: string;
  /**
   * What to do while the board takes a drop (`Pick a column to drop your
   * disc`): the board's description for assistive technology; `''` while
   * someone else is to move. Leave it out when nobody is to move (the game is over).
   */
  readonly prompt?: string | undefined;
  /**
   * The prompt while a column is pointed at or focused and would take the
   * disc (`Drop in column 6`), so the person reads where it will go before
   * they let go. Leave it out to keep `prompt` throughout.
   */
  readonly previewPrompt?: ((column: number) => string) | undefined;
  /**
   * The game is over: the board scrolls, by as little as it takes, to be
   * fully in view, so the deciding discs are never below the fold.
   */
  readonly finished?: boolean | undefined;
  /** Keyboard guidance, revealed on keyboard focus and described to assistive technology. */
  readonly keyboardHelp?: string | undefined;
  /** Explain a full column and how to choose another while it is targeted. */
  readonly fullColumnPrompt?: ((column: number) => string) | undefined;
  readonly testId: string;
  readonly columnTestId: (column: number) => string;
  readonly cellLabel: (column: number, row: number, disc: number) => string;
  readonly columnLabel: (
    column: number,
    occupied: number,
    full: boolean
  ) => string;
  readonly onDrop: (column: number) => void;
  readonly onAim?: ((column: number) => void) | undefined;
  readonly onRefuseDrop?: ((column: number) => void) | undefined;
};
export function discColumnCell(column: number): string {
  return `column-${column}`;
}

/**
 * A flat rack of columns a disc drops down. Each column is one native,
 * full-height button. Numbered racks keep column references aligned with
 * the move list and display keyboard help and confirmation above the discs.
 * While the board takes a drop the column pointed at or focused takes a
 * tint, and its landing cell shows a dashed, empty outline in the dropping
 * side's colour; with `dropMarkers`, each column with room first shows a
 * faint arrow in its top hole.
 * The last disc played falls into place (not under reduced motion), and
 * once four connect they sit in white sockets while every disc stays readable. As a
 * `GameBoardStage` preview (a game still being set up) it draws only its
 * discs: no prompt or numbers.
 */
export function DiscDropBoard(props: DiscDropBoardProps): JSX.Element {
  const promptId = createUniqueId();
  const keyboardHelpId = createUniqueId();
  const thumbnail = useGameBoardPreview();
  const promptLine = (): boolean => props.prompt !== undefined && !thumbnail();
  const dropMarkers = (): boolean =>
    props.dropMarkers === true &&
    props.interactive &&
    props.popMode !== true &&
    !thumbnail();
  let root: HTMLDivElement | undefined;
  const input = createBoardInput(props, () => root, thumbnail);
  createFinishReveal(
    () => props.finished === true && !thumbnail(),
    () => root
  );
  return (
    <div
      ref={root}
      class={styles['board']}
      data-game-surface="connect-four"
      role="group"
      aria-label={props.label}
      aria-describedby={describedBy(
        idWhen(promptLine() && isPrompting(props.prompt), promptId),
        idWhen(!thumbnail() && Boolean(props.keyboardHelp), keyboardHelpId)
      )}
      data-board-drawing
      data-board-sizing="width"
      data-preview-cell={input.target() ?? -1}
      data-cells={JSON.stringify(props.cells)}
      data-playable={String(props.interactive && !thumbnail())}
      data-follow={(!thumbnail() && props.animated !== false) || undefined}
      data-won={String(props.winning.length > 0)}
      data-pop-mode={props.popMode ? 'true' : undefined}
      data-drop-markers={dropMarkers() ? 'true' : undefined}
      data-numbered={String(input.numbered())}
      data-keyboard-help={String(input.keyboard())}
      {...dataAttrs({ component: 'DiscDropBoard', testid: props.testId })}
      style={rackStyle(props.columns, props.rows)}
    >
      <Show when={promptLine()}>
        <BoardPrompt board={props} input={input} id={promptId} />
      </Show>
      <Show when={input.refusing()}>
        <BoardRefusal
          reason={input.promptText()}
          dataSet={{ testid: `${props.testId}-refusal` }}
        />
      </Show>
      <RackGuide
        id={keyboardHelpId}
        target={input.target()}
        board={props}
        text={thumbnail() ? undefined : props.keyboardHelp}
      />
      <DiscColumns board={props} input={input} thumbnail={thumbnail()} />
    </div>
  );
}

const rackStyle = (columns: number, rows: number) => ({
  '--disc-rows': rows,
  '--disc-columns': columns,
  '--disc-hole': rackPaint.hole,
  '--disc-rack': rackPaint.surface,
  '--disc-red': rackPaint.red,
  '--disc-gold': rackPaint.gold,
  '--disc-circle': rackPaint.circle,
  '--disc-diamond': rackPaint.diamond,
});

type BoardInput = ReturnType<typeof createBoardInput>;

function DiscColumns(props: {
  board: DiscDropBoardProps;
  input: BoardInput;
  thumbnail: boolean;
}): JSX.Element {
  return (
    <RackViewport
      board={props.board}
      enabled={!props.thumbnail && props.board.interactive}
      preview={props.input.aimPreview}
      commit={props.input.drop}
    >
      <Show when={props.board.winning.length >= (props.board.connect ?? 4)}>
        <WinningLine
          winning={props.board.winning}
          columns={props.board.columns}
          rows={props.board.rows}
          connect={props.board.connect}
        />
      </Show>
      <For each={props.input.columns()}>
        {(column) => (
          <Column
            board={props.board}
            column={column}
            thumbnail={props.thumbnail}
            target={props.input.target()}
            preview={props.input.hoverPreview}
            drop={props.input.drop}
            focus={props.input.focus}
            navigate={props.input.navigate}
            tabStop={props.input.tabStop() === column}
          />
        )}
      </For>
    </RackViewport>
  );
}

function isPrompting(prompt: string | undefined): boolean {
  return (prompt ?? '').length > 0;
}

function idWhen(shown: boolean, id: string): string | undefined {
  return shown ? id : undefined;
}

function BoardPrompt(props: {
  board: DiscDropBoardProps;
  input: BoardInput;
  id: string;
}): JSX.Element {
  const turn = (): boolean =>
    isPrompting(props.board.prompt) && props.board.interactive;
  const confirming = () =>
    props.board.confirming === true &&
    (!props.input.keyboard() || props.board.chosen != null);
  const visible = (): boolean => props.input.refusing() || confirming();
  const text = (): string => props.input.promptText() || '\u00a0';
  return (
    <p
      id={props.id}
      data-turn={turn() ? props.board.active : undefined}
      data-notice={props.input.refusing() ? 'refused' : String(confirming())}
      class={`${styles['prompt']} text textCaption`}
      data-testid={`${props.board.testId}-prompt`}
    >
      <Show when={visible()} fallback={text()}>
        <SwapText>{text()}</SwapText>
      </Show>
    </p>
  );
}

function focusColumn(
  root: HTMLDivElement | undefined,
  column: number,
  options?: FocusOptions
): void {
  root?.querySelector<HTMLButtonElement>(`[data-column="${column}"]`)?.focus(options);
}

function createBoardPreview(props: DiscDropBoardProps) {
  const [preview, setPreview] = createSignal<number | null>(null);
  const hoverPreview = (column: number | null): void => void setPreview(column);
  const aimPreview = (column: number | null): void => {
    const prev = preview();
    setPreview(column);
    const valid =
      column !== null && column >= 0 && landing(props, column) !== null;
    if (column !== prev && props.interactive && valid) props.onAim?.(column);
  };
  return { preview, setPreview, hoverPreview, aimPreview };
}

const MAX_RACK_DIMENSION = 64;

function rackRange(count: number): number[] {
  assert.inRange(count, 0, MAX_RACK_DIMENSION, 'rack dim out of bounds');
  return Array.from({ length: count }, (_, n) => n);
}

function createBoardInput(
  props: DiscDropBoardProps,
  root: () => HTMLDivElement | undefined,
  thumbnail: () => boolean
) {
  const { preview, setPreview, hoverPreview, aimPreview } =
    createBoardPreview(props);
  const keys = createColumnFocus(() => setPreview(null));
  const { focused, focus } = keys;
  createSteadyEffect(
    () => props.focusRequest,
    (request) => {
      if (request && props.interactive && !thumbnail())
        focusColumn(root(), request.column, { preventScroll: true });
    },
    { defer: true }
  );
  const columns = createMemo(() => rackRange(props.columns));
  const numbered = () => props.numbered === true && !thumbnail();
  const target = createMemo(() => {
    if (thumbnail() || props.finished) return null;
    const column = props.interactive
      ? (preview() ?? focused() ?? props.chosen)
      : props.reviewColumn;
    return column != null && column >= 0 && column < props.columns
      ? landing(props, column)
      : null;
  });
  const refusing = (): boolean =>
    isRefusing(props, target(), preview() ?? focused()) &&
    props.fullColumnPrompt !== undefined;
  const promptText = (): string =>
    boardPrompt(props, target(), preview() ?? focused());
  const navigate = (event: KeyboardEvent, column: number): void => {
    const key = event.key;
    if (key === 'Enter' || key === ' ') {
      focus(column, true);
      return;
    }
    const next =
      nextColumn(key, column, props.columns) ??
      (numbered() ? numberedColumn(event, props.columns) : null);
    if (next === null) return;
    event.preventDefault();
    focusColumn(root(), next);
    if (next === column) focus(next, true);
  };
  return {
    drop(column: number) {
      if (!props.interactive) return;
      if (landing(props, column) !== null) props.onDrop(column);
      else props.onRefuseDrop?.(column);
    },
    hoverPreview,
    aimPreview,
    ...keys,
    columns,
    numbered,
    target,
    refusing,
    promptText,
    navigate,
  };
}

function describedBy(...ids: (string | undefined)[]): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}

function createFinishReveal(
  finished: () => boolean,
  board: () => HTMLElement | undefined
): void {
  createSteadyEffect(finished, (over) => {
    if (over) board()?.scrollIntoView({ block: 'nearest' });
  });
}

function boardPrompt(
  props: DiscDropBoardProps,
  at: number | null,
  column: number | null
): string {
  return column !== null && isRefusing(props, at, column)
    ? fullColumnText(props, column)
    : previewText(props, at);
}

function isRefusing(
  props: DiscDropBoardProps,
  at: number | null,
  column: number | null
): boolean {
  return (
    props.interactive &&
    isPrompting(props.prompt) &&
    column !== null &&
    column >= 0 &&
    at === null
  );
}

function fullColumnText(props: DiscDropBoardProps, column: number): string {
  return props.fullColumnPrompt?.(column) ?? props.prompt ?? '';
}

function previewText(props: DiscDropBoardProps, at: number | null): string {
  const named = props.previewPrompt;
  if (at === null || named === undefined || !isPrompting(props.prompt)) {
    return props.prompt ?? '';
  }
  assert.positiveInteger(props.columns, 'columns must be positive int');
  return named(at % props.columns);
}

function landing(board: DiscDropBoardProps, column: number): number | null {
  if (board.popMode === true) {
    return board.poppableColumns?.includes(column) === true ? column : null;
  }
  for (let row = 0; row < board.rows; row++)
    if (board.cells[row * board.columns + column] === 0)
      return row * board.columns + column;
  return null;
}
type ColumnProps = {
  board: DiscDropBoardProps;
  column: number;
  thumbnail: boolean;
  tabStop: boolean;
  target: number | null;
  preview: (column: number | null) => void;
  drop: (column: number) => void;
  focus: (column: number | null, fromKeyboard?: boolean) => void;
  navigate: (event: KeyboardEvent, column: number) => void;
};

function columnSignature(
  board: DiscDropBoardProps,
  column: number,
  rows: readonly number[]
): number {
  let hash = 0;
  for (const row of rows) {
    hash = hash * 3 + (board.cells[row * board.columns + column] ?? 0);
  }
  return hash;
}

function Column(props: ColumnProps): JSX.Element {
  const descriptionId = createUniqueId();
  const rows = createMemo(() =>
    rackRange(props.board.rows).map((n) => props.board.rows - n - 1)
  );
  const signature = createMemo(() =>
    columnSignature(props.board, props.column, rows())
  );
  return (
    <>
      <ColumnButton
        {...props}
        rows={rows}
        signature={signature}
        descriptionId={descriptionId}
      />
      <ColumnDescription
        board={props.board}
        column={props.column}
        rows={rows}
        signature={signature}
        id={descriptionId}
      />
    </>
  );
}

function occupiedCount(
  board: DiscDropBoardProps,
  column: number,
  rows: readonly number[]
): number {
  return rows.filter((row) => board.cells[row * board.columns + column] !== 0)
    .length;
}

function columnShortcuts(interactive: boolean, number: number | null): string {
  const base = 'ArrowLeft ArrowRight Home End';
  const keys = interactive ? `${base} Enter Space` : base;
  return number !== null && number <= 9 ? `${keys} ${number}` : keys;
}

type ColumnButtonProps = ColumnProps & {
  rows: () => number[];
  signature: () => number;
  descriptionId: string;
};

function ColumnButton(props: ColumnButtonProps): JSX.Element {
  const full = createMemo(() => {
    props.signature();
    return landing(props.board, props.column) === null;
  });
  const occupied = createMemo(() => {
    props.signature();
    return occupiedCount(props.board, props.column, props.rows());
  });
  const destination = createMemo(() => {
    if (props.target === null) return null;
    assert.positiveInteger(props.board.columns, 'columns positive int');
    return props.target % props.board.columns === props.column
      ? props.target
      : null;
  });
  return (
    <SdkButton
      aria-describedby={props.descriptionId}
      tabindex={props.tabStop ? 0 : -1}
      aria-keyshortcuts={columnShortcuts(
        props.board.interactive && !full(),
        props.board.numbered && !props.thumbnail ? props.column + 1 : null
      )}
      type="button"
      class={styles['column']}
      data-column={props.column}
      data-companion-cell={discColumnCell(props.column)}
      data-testid={props.board.columnTestId(props.column)}
      aria-label={props.board.columnLabel(props.column, occupied(), full())}
      aria-disabled={ariaBoolean(!props.board.interactive || full())}
      data-full={String(full())}
      data-previewed={String(destination() !== null)}
      onPointerMove={(event) => {
        if (!event.buttons && event.pointerType !== 'touch')
          props.preview(props.column);
      }}
      onPointerLeave={() => props.preview(null)}
      onPointerCancel={() => props.preview(null)}
      onFocus={(event) =>
        props.focus(props.column, focusVisible(event.currentTarget))
      }
      onBlur={() => props.focus(null)}
      onKeyDown={(event) => {
        if (event.repeat && event.key === 'Enter') event.preventDefault();
        props.navigate(event, props.column);
      }}
      onClick={() => props.drop(props.column)}
    >
      <ColumnFill
        board={props.board}
        column={props.column}
        rows={props.rows}
        thumbnail={props.thumbnail}
        target={destination()}
        previewed={destination() !== null}
      />
    </SdkButton>
  );
}

function ColumnFill(props: {
  board: DiscDropBoardProps;
  column: number;
  rows: () => number[];
  thumbnail: boolean;
  target: number | null;
  previewed: boolean;
}): JSX.Element {
  return (
    <>
      <Show when={!props.thumbnail}>
        <DropMarker
          board={props.board}
          column={props.column}
          previewed={
            props.previewed && (props.board.interactive || !props.board.popMode)
          }
        />
      </Show>
      <For each={props.rows()}>
        {(row) => (
          <DiscCell
            board={props.board}
            column={props.column}
            row={row}
            target={props.target}
          />
        )}
      </For>
    </>
  );
}

function ColumnDescription(props: {
  board: DiscDropBoardProps;
  column: number;
  rows: () => number[];
  signature: () => number;
  id: string;
}): JSX.Element {
  const text = createMemo(() => {
    props.signature();
    return props
      .rows()
      .map((row) =>
        props.board.cellLabel(
          props.column,
          row,
          props.board.cells[row * props.board.columns + props.column] ?? 0
        )
      )
      .join('. ');
  });
  return (
    <span id={props.id} class={styles['hidden']}>
      {text()}
    </span>
  );
}

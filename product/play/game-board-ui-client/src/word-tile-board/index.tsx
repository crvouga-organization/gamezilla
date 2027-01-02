import '@platform/ui-client/game-surface-tokens.css';
import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  createFrameResizeObserver,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { StackVertical } from '@platform/ui-client/stack';
import { useUiCue } from '@platform/ui-client/theme-context';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import { dataAttrs } from '@platform/ui-shared/component-id';
import paint from '@product/game-ui-client/game-tile/game-tile.module.css';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { cellGridStep } from '../cell-grid-board/index';
import styles from './word-tile-board.module.css';
import { BoardRows } from './word-tile-cell';
import { startTileMove } from './word-tile-drag';
import { bindWordPointers } from './word-tile-navigation';
import { createWordTileZoom, WordTileReadout } from './word-tile-zoom';

export const LettersBeside = createContext<Accessor<boolean>>(() => false);

export type WordTileSquare = 'DL' | 'TL' | 'DW' | 'TW' | 'start';
type WordTileCellState = 'empty' | 'committed' | 'tentative' | 'recent';

export type WordTileBoardCell = {
  readonly id: string;
  readonly letter: string;
  readonly points: number | null;
  readonly square: WordTileSquare | null;
  readonly state: WordTileCellState;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly enabled: boolean;
};

function sameCell(a: WordTileBoardCell, b: WordTileBoardCell): boolean {
  return (
    a.id === b.id &&
    a.letter === b.letter &&
    a.points === b.points &&
    a.square === b.square &&
    a.state === b.state &&
    a.label === b.label &&
    a.detail === b.detail &&
    a.enabled === b.enabled
  );
}

function reuseUnchangedCells(
  previous: readonly WordTileBoardCell[],
  next: readonly WordTileBoardCell[]
): readonly WordTileBoardCell[] {
  let changed = previous.length !== next.length;
  const kept = next.map((cell, index) => {
    const before = previous[index];
    if (before !== undefined && sameCell(before, cell)) return before;
    changed = true;
    return cell;
  });
  return changed ? kept : previous;
}

function centreIndex(
  board: Pick<WordTileBoardProps, 'rowLabels' | 'columnLabels'>
): number {
  return (
    Math.floor(board.rowLabels.length / 2) * board.columnLabels.length +
    Math.floor(board.columnLabels.length / 2)
  );
}

function createStableCells(
  read: () => readonly WordTileBoardCell[]
): () => readonly WordTileBoardCell[] {
  return createMemo<readonly WordTileBoardCell[]>((previous) =>
    reuseUnchangedCells(previous ?? [], read())
  );
}

export type WordTileCursor = {
  readonly cell: string;
  readonly direction: 'across' | 'down';
};

export type WordTileBoardProps = {
  readonly onMoveTile?: (source: string, destination: string | null) => void;
  readonly dropBoardId?: string | undefined;
  /** Compact fitted board leaves room for rack and puzzle actions; enlarged cells stay full size. */
  readonly measure?: 'full' | 'compact';
  readonly label: string;
  readonly testId: string;
  readonly columnLabels: readonly string[];
  readonly rowLabels: readonly string[];
  /** Row-major, one per column and row. */
  readonly cells: readonly WordTileBoardCell[];
  /** Short printed names of the squares (`2L`, `3W`, `★`). */
  readonly squareText: (square: WordTileSquare) => string;
  readonly showPoints?: boolean | undefined;
  readonly onActivate?: ((id: string) => void) | undefined;
  /** Whether pressing a square changes anything; a press that does nothing makes no sound. */
  readonly canActivate?: ((id: string) => boolean) | undefined;
  readonly cursor?: WordTileCursor | null | undefined;
  readonly onBoardKey?:
    | ((event: KeyboardEvent, id: string) => boolean)
    | undefined;
  readonly describedBy?: string | undefined;
  /** A board nobody here can play on opens fitted on phones, so it never becomes a scroll area with nothing to focus. */
  readonly readOnly?: boolean | undefined;
};

function focusCell(root: HTMLDivElement | undefined, index: number): void {
  const cell = root?.querySelector<HTMLButtonElement>(
    `[data-index="${index}"]`
  );
  cell?.focus();
  cell?.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
    behavior: 'instant',
  });
}

function boardKeyboard(
  board: WordTileBoardProps,
  overview: Accessor<boolean>,
  onFocus: (index: number) => void
): (event: KeyboardEvent, index: number) => void {
  return (event, index) => {
    const cellId = board.cells[index]?.id;
    if (
      !overview() &&
      !board.readOnly &&
      cellId !== undefined &&
      board.onBoardKey?.(event, cellId) === true
    ) {
      event.preventDefault();
      return;
    }
    const next = cellGridStep(event, index, {
      columns: board.columnLabels.length,
      rows: board.rowLabels.length,
    });
    if (next === null) return;
    event.preventDefault();
    onFocus(next);
  };
}

type GutterCache = { x: number | undefined; y: number | undefined };

type GutterPlan = {
  readonly setX: number | null;
  readonly setY: number | null;
  readonly width: number;
  readonly height: number;
  readonly hasSize: boolean;
};

function planViewportGutters(
  element: HTMLDivElement,
  first: boolean,
  cache: GutterCache
): GutterPlan {
  const clientWidth = element.clientWidth;
  const clientHeight = element.clientHeight;
  const x = element.offsetWidth - clientWidth;
  const y = element.offsetHeight - clientHeight;
  const setX = x !== cache.x && (!first || x !== 0) ? x : null;
  const setY = y !== cache.y && (!first || y !== 0) ? y : null;
  if (setX !== null) cache.x = setX;
  if (setY !== null) cache.y = setY;
  return {
    setX,
    setY,
    width: clientWidth,
    height: clientHeight,
    hasSize: clientWidth > 0 && clientHeight > 0,
  };
}

function applyViewportGutters(element: HTMLDivElement, plan: GutterPlan): void {
  if (plan.setX !== null)
    element.parentElement?.style.setProperty(
      '--word-tile-gutter-x',
      `${plan.setX}px`
    );
  if (plan.setY !== null)
    element.style.setProperty('--word-tile-gutter-y', `${plan.setY}px`);
}

type ScrollTarget = { readonly left: number; readonly top: number };

type PendingViewportUpdate = {
  readonly element: HTMLDivElement;
  readonly plan: GutterPlan;
  readonly scroll: ScrollTarget | null;
};

function applyViewportUpdate(update: PendingViewportUpdate): void {
  if (update.scroll !== null) {
    update.element.scrollLeft = update.scroll.left;
    update.element.scrollTop = update.scroll.top;
  }
  applyViewportGutters(update.element, update.plan);
}

function listenUserViewportMove(
  element: HTMLDivElement,
  onMove: () => void
): () => void {
  element.addEventListener('pointerdown', onMove, { passive: true });
  element.addEventListener('wheel', onMove, { passive: true });
  element.addEventListener('keydown', onMove);
  return () => {
    element.removeEventListener('pointerdown', onMove);
    element.removeEventListener('wheel', onMove);
    element.removeEventListener('keydown', onMove);
  };
}

function observePrecisionElement(
  element: HTMLDivElement,
  view: Window | null,
  read: (deferWrite: boolean) => number | undefined
): () => void {
  const cancelSettle =
    view !== null
      ? settleBeforePaint(view, () => read(true), { passes: 1, after: true })
      : undefined;
  if (typeof ResizeObserver === 'undefined') {
    if (cancelSettle === undefined) queueMicrotask(() => read(false));
    return () => cancelSettle?.();
  }
  const onResize = () => {
    read(false);
  };
  const observer =
    view !== null
      ? createFrameResizeObserver(view, onResize)
      : new ResizeObserver(onResize);
  observer?.observe(element);
  return () => {
    cancelSettle?.();
    observer?.disconnect();
  };
}

function watchPrecisionViewport(
  element: HTMLDivElement,
  planCenter: () => ScrollTarget | null,
  scheduleWrite: (update: PendingViewportUpdate) => void
): () => void {
  let disposed = false;
  let first = true;
  let userMoved = false;
  let lastWidth: number | undefined;
  let lastHeight: number | undefined;
  const gutters: GutterCache = { x: undefined, y: undefined };
  const stopMove = listenUserViewportMove(element, () => {
    userMoved = true;
  });
  const planScroll = (sizeChanged: boolean) =>
    sizeChanged && !userMoved ? untrack(planCenter) : null;
  const read = (deferWrite: boolean): number | undefined => {
    if (disposed || !element.isConnected) return undefined;
    const plan = planViewportGutters(element, first, gutters);
    if (!plan.hasSize) return undefined;
    const sizeChanged = plan.width !== lastWidth || plan.height !== lastHeight;
    const guttersChanged = plan.setX !== null || plan.setY !== null;
    if (!sizeChanged && !guttersChanged) return plan.height;
    const scroll = planScroll(sizeChanged);
    const update: PendingViewportUpdate = { element, plan, scroll };
    if (deferWrite) scheduleWrite(update);
    else applyViewportUpdate(update);
    lastWidth = plan.width;
    lastHeight = plan.height;
    first = false;
    return plan.height;
  };
  const stopObserve = observePrecisionElement(
    element,
    element.ownerDocument.defaultView,
    read
  );
  return () => {
    disposed = true;
    stopMove();
    stopObserve();
  };
}

function createPrecisionCenter(
  viewport: () => HTMLDivElement | undefined,
  root: () => HTMLDivElement | undefined,
  zoom: ReturnType<typeof createWordTileZoom>,
  aim: () => number
): (index: number) => void {
  const { enlarged, restore } = zoom;
  const [pendingWrite, setPendingWrite] =
    createSignal<PendingViewportUpdate | null>(null);
  createSteadyEffect(
    pendingWrite,
    (update) => {
      if (update?.element.isConnected && untrack(enlarged))
        applyViewportUpdate(update);
    },
    { equals: Object.is }
  );
  const planCenterOn = (index: number): ScrollTarget | null => {
    const element = viewport();
    if (!element || !enlarged()) return null;
    const cell = root()?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!cell) return null;
    const bounds = cell.getBoundingClientRect();
    const clip = element.getBoundingClientRect();
    return {
      left:
        element.scrollLeft +
        bounds.left -
        clip.left -
        (element.clientWidth - bounds.width) / 2,
      top:
        element.scrollTop +
        bounds.top -
        clip.top -
        (element.clientHeight - bounds.height) / 2,
    };
  };
  const centerOn = (index: number): void => {
    const element = viewport();
    const scroll = planCenterOn(index);
    if (!element || scroll === null) return;
    element.scrollLeft = scroll.left;
    element.scrollTop = scroll.top;
  };
  createSteadyEffect(
    () => (enlarged() ? viewport() : undefined),
    (element) =>
      element
        ? watchPrecisionViewport(
            element,
            () => restore() ?? planCenterOn(aim()),
            setPendingWrite
          )
        : undefined
  );
  return centerOn;
}

function middleOf(indexes: readonly number[]): number | undefined {
  return indexes[Math.floor(indexes.length / 2)];
}

function createLastPlay(cells: () => readonly WordTileBoardCell[]) {
  const where = (state: WordTileCellState): readonly number[] =>
    cells().flatMap((cell, index) => (cell.state === state ? [index] : []));
  const played = createMemo(() => middleOf(where('recent')));
  const drafting = createMemo(() => where('tentative').length > 0);
  return { played, arrived: () => (drafting() ? undefined : played()) };
}

function createFocusState(props: WordTileBoardProps) {
  const [selectedIndex, setFocusIndex] = createSignal<number>();
  const focusIndex = () => selectedIndex() ?? centreIndex(props);
  return { selectedIndex, focusIndex, setFocusIndex };
}

function createBoardMoves(
  props: WordTileBoardProps,
  root: () => HTMLDivElement | undefined,
  viewport: () => HTMLDivElement | undefined
): void {
  const cue = useUiCue();
  const movable = createMemo(() =>
    !props.readOnly && props.dropBoardId && props.onMoveTile
      ? viewport()
      : undefined
  );
  createSteadyEffect(movable, (clip) => {
    const board = root();
    if (!clip || !board) return undefined;
    return bindWordPointers(clip, (event) =>
      startTileMove(board, event, { board: props, cue })
    );
  });
}

function createBoardView(props: WordTileBoardProps) {
  const { selectedIndex, focusIndex, setFocusIndex } = createFocusState(props);
  const [viewport, setViewport] = createSignal<HTMLDivElement>();
  const zoom = createWordTileZoom(props, viewport, useContext(LettersBeside));
  const cells = createStableCells(() => props.cells);
  let element: HTMLDivElement | undefined;
  const root = (): HTMLDivElement | undefined => element;
  const setRoot = (value: HTMLDivElement): void => {
    element = value;
  };
  createBoardMoves(props, root, () =>
    zoom.overview() ? undefined : viewport()
  );
  const lastPlay = createLastPlay(cells);
  const centerOn = createPrecisionCenter(
    viewport,
    root,
    zoom,
    () => selectedIndex() ?? lastPlay.played() ?? centreIndex(props)
  );
  createSteadyEffect(lastPlay.arrived, (index) => {
    if (index !== undefined) untrack(() => centerOn(index));
  });
  createSteadyEffect(
    () => props.cursor?.cell,
    (cursorCell) => {
      if (cursorCell === undefined || !element) return;
      const index = untrack(cells).findIndex(
        (entry) => entry.id === cursorCell
      );
      if (index < 0) return;
      setFocusIndex(index);
      if (element.contains(element.ownerDocument.activeElement))
        focusCell(element, index);
    }
  );
  const view = {
    enlarged: zoom.enlarged,
    cells,
    label: () => cells()[focusIndex()]?.label ?? '',
    detail: () => cells()[focusIndex()]?.detail,
  };
  const onKey = boardKeyboard(props, zoom.overview, (next) => {
    setFocusIndex(next);
    focusCell(element, next);
  });
  return {
    view,
    zoom,
    focusIndex,
    setFocusIndex,
    setRoot,
    setViewport,
    onKey,
  };
}

type BoardState = ReturnType<typeof createBoardView>;

function BoardViewport(props: {
  board: WordTileBoardProps;
  state: BoardState;

  measure: 'full' | 'compact';
}): JSX.Element {
  const view = () => props.state.view;
  return (
    <div
      ref={props.state.setViewport}
      class={styles['viewport']}
      data-enlarged={String(view().enlarged())}
      data-measure={props.measure}
      role="region"
      aria-label={t`Scrollable word board`}
    >
      <div
        data-drop-board={
          props.board.readOnly || props.state.zoom.overview()
            ? undefined
            : props.board.dropBoardId
        }
        ref={props.state.setRoot}
        class={`${styles['board']} ${paint['wordSurface']}`}
        data-game-surface="word-tiles"
        data-measure={props.measure}
        data-enlarged={String(view().enlarged())}
        role="group"
        aria-label={props.board.label}
        aria-describedby={
          !props.board.readOnly &&
          props.board.dropBoardId &&
          props.board.onMoveTile
            ? [props.board.describedBy, props.board.testId + '-gestures']
                .filter(Boolean)
                .join(' ')
            : props.board.describedBy
        }
        data-testid={props.board.testId}
        data-columns={props.board.columnLabels.length}
        {...dataAttrs({ component: 'WordTileBoard' })}
        style={{ '--word-tile-columns': props.board.columnLabels.length }}
      >
        <BoardRows
          board={props.board}
          zoomHere={
            props.state.zoom.overview() ? props.state.zoom.zoomHere : undefined
          }
          enlarged={view().enlarged()}
          cells={view().cells}
          focusIndex={props.state.focusIndex}
          onFocusIndex={props.state.setFocusIndex}
          onKey={props.state.onKey}
        />
      </div>
    </div>
  );
}

/** The full grid fits on desktop. Phones scroll native-size cells with sticky coordinates. */
export function WordTileBoard(props: WordTileBoardProps): JSX.Element {
  const state = createBoardView(props);
  return (
    <StackVertical gap="none">
      <Show when={!props.readOnly && props.dropBoardId && props.onMoveTile}>
        <VisuallyHidden>
          <span id={props.testId + '-gestures'}>
            {state.zoom.overview()
              ? t`Choose a square to zoom in without placing a tile.`
              : t`Drag a tentative tile to move it or tap its rack slot to return it.`}
          </span>
        </VisuallyHidden>
      </Show>
      <div
        class={styles['precision']}
        data-adjustable={state.zoom.adjustable() || undefined}
      >
        <BoardViewport
          board={props}
          state={state}
          measure={props.measure ?? 'full'}
        />
        <WordTileReadout
          zoom={state.zoom}
          label={state.view.label()}
          detail={state.view.detail()}
          testId={props.testId}
        />
      </div>
    </StackVertical>
  );
}

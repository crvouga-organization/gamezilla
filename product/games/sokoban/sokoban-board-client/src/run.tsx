import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useUiCue } from '@platform/ui-client/theme-context';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { useDirectionPadKeyboard } from '@product/game-board-ui-client/direction-pad';
import {
  TileBoard,
  type TileBoardDirection,
  type TileBoardPiece,
} from '@product/game-board-ui-client/tile-board';
import type { BoardRefusalProps } from '@product/game-ui-client/game-board-stage';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { useWarehouseGestures } from './gestures';
import { warehouseArt } from './piece';
import type { SokobanBoard, SokobanPosition, Words } from './tiles';
import {
  type BoardWindow,
  cellOf,
  createSokobanTiles,
  followAxis,
  indexInWindow,
  sokobanPieces,
} from './tiles';
import {
  type Target,
  WarehouseCamera,
  WarehouseChip,
  WarehouseTargets,
} from './view-tools';

type Props = {
  readonly testId?: string;
  readonly board: SokobanBoard;
  readonly pieces: SokobanPosition;
  readonly words: Words;
  readonly active: boolean;
  readonly practiceAtStart?: boolean;
  readonly preference?: 'closer' | 'whole' | undefined;
  readonly refusal?: BoardRefusalProps | undefined;
  readonly tapEnabled?: boolean;
  readonly deadlockedCrates?: ReadonlySet<number> | undefined;
  readonly onDirection: (
    direction: TileBoardDirection,
    repeated?: boolean
  ) => void;
  readonly onDrag?: (from: number, to: number) => boolean;
  readonly onTile: (index: number) => void;
};

type OutsideCount = { readonly crates: number; readonly goals: number };

function nextFrame(
  layout: SokobanBoard,
  position: SokobanPosition,
  closer: boolean,
  previous: BoardWindow | undefined
): BoardWindow {
  const columns = closer ? Math.min(6, layout.width) : layout.width;
  const rows = closer ? Math.min(6, layout.height) : layout.height;
  const same = previous?.columns === columns && previous.rows === rows;
  const left = followAxis(
    same ? previous.left : undefined,
    columns,
    layout.width,
    position.worker.x
  );
  const top = followAxis(
    same ? previous.top : undefined,
    rows,
    layout.height,
    position.worker.y
  );
  if (same && previous.left === left && previous.top === top) return previous;
  return { columns, rows, left, top };
}

function framedPiece(
  piece: TileBoardPiece,
  frame: BoardWindow,
  prior: TileBoardPiece | undefined
): TileBoardPiece {
  const column = piece.column - frame.left;
  const row = piece.row - frame.top;
  const art = piece.art ?? warehouseArt[piece.tone];
  if (
    prior?.id === piece.id &&
    prior.tone === piece.tone &&
    prior.art === art &&
    prior.column === column &&
    prior.row === row
  )
    return prior;
  return { ...piece, art, column, row };
}

function hiddenGoalCount(layout: SokobanBoard, shown: BoardWindow): number {
  if (shown.columns === layout.width && shown.rows === layout.height) return 0;
  return layout.squares.reduce(
    (count, square, index) =>
      square === 'goal' && indexInWindow(cellOf(layout, index), shown) < 0
        ? count + 1
        : count,
    0
  );
}

function outsideWindow(
  layout: SokobanBoard,
  position: SokobanPosition,
  shown: BoardWindow,
  hiddenGoals: number
): OutsideCount {
  let goals = hiddenGoals;
  let crates = 0;
  for (const crate of position.crates) {
    if (indexInWindow(crate, shown) >= 0) continue;
    crates++;
    if (layout.squares[crate.y * layout.width + crate.x] === 'goal') goals--;
  }
  return { crates, goals };
}

function createView(props: Props, closer: () => boolean) {
  const board = createMemo(() => props.board);
  const frame = createMemo<BoardWindow>((previous) =>
    nextFrame(board(), props.pieces, closer(), previous)
  );
  const indexInBoard = (index: number) => {
    const shown = frame();
    const cols = shown.columns;
    assert.positiveInteger(cols, 'sokoban frame columns must be positive');
    return (
      (Math.floor(index / cols) + shown.top) * props.board.width +
      (index % cols) +
      shown.left
    );
  };
  const placePieces = createMemo(() =>
    createSokobanTiles(board(), props.words, frame())
  );
  const tiles = createMemo(() =>
    placePieces()(props.pieces, props.deadlockedCrates)
  );
  const pieces = createMemo<readonly TileBoardPiece[]>((previous) => {
    const shown = frame();
    return sokobanPieces(board(), props.pieces, props.deadlockedCrates).map(
      (piece, index) => framedPiece(piece, shown, previous?.[index])
    );
  });
  const hiddenGoals = createMemo(() => hiddenGoalCount(board(), frame()));
  const outside = createMemo(() =>
    outsideWindow(board(), props.pieces, frame(), hiddenGoals())
  );
  return { frame, tiles, pieces, indexInBoard, outside };
}

function OutsideChip(props: { readonly outside: OutsideCount }): JSX.Element {
  return (
    <WarehouseChip
      testId="sokoban-outside-view"
      crates={props.outside.crates}
      goals={props.outside.goals}
    >
      <Show
        when={props.outside.crates + props.outside.goals > 0}
        fallback={
          <Supplement purpose="description">
            <Trans>Every crate and open goal is in view</Trans>
          </Supplement>
        }
      >
        <Trans>
          Out of view:{' '}
          <Plural value={props.outside.crates} one="# crate" other="# crates" />{' '}
          ·{' '}
          <Plural
            value={props.outside.goals}
            one="# open goal"
            other="# open goals"
          />
        </Trans>
      </Show>
    </WarehouseChip>
  );
}

function useTargets(
  view: ReturnType<typeof createView>,
  props: Props,
  closer: () => boolean,
  canClose: () => boolean
) {
  const { t } = useLingui();
  const worker = () => indexInWindow(props.pieces.worker, view.frame());
  const targets = createMemo(() => {
    const at = worker();
    const width = view.frame().columns;
    assert.positiveInteger(width, 'sokoban frame columns must be positive');
    const tiles = view.tiles();
    const occupied = new Set(
      view.pieces().map((piece) => piece.row * width + piece.column)
    );
    const moves: Target[] = [];
    for (const index of [at - width, at + width, at - 1, at + 1]) {
      const tile = tiles[index];
      if (tile?.terrain !== 'open' || props.tapEnabled === false) continue;
      if (
        Math.abs((index % width) - (at % width)) +
          Math.abs(Math.floor(index / width) - Math.floor(at / width)) !==
        1
      )
        continue;
      moves.push(
        occupied.has(index)
          ? { index, label: t`Push ${tile.label}`, kind: 'push' }
          : { index, label: t`Walk to ${tile.label}`, kind: 'walk' }
      );
    }
    if (!canClose()) return moves;
    return [
      ...moves,
      {
        index: at,
        label: closer() ? t`Show whole board` : t`Look closer`,
        kind: 'actor' as const,
      },
    ];
  });
  return { worker, targets };
}

/** A full-board overview with an optional readable view around the worker. */
export function WarehouseRun(props: Props): JSX.Element {
  const boardTestId = untrack(() => props.testId ?? 'sokoban-board');
  useDirectionPadKeyboard({
    enabled: () => props.active,
    boardTestId,
    onDirection: (d, repeat) => props.onDirection(d, repeat),
  });
  const { t } = useLingui();
  const { view, bind, tap, targets, closeView, canClose, toggle } =
    useBoardCamera(props);
  return (
    <WarehouseCamera
      adjustable={canClose()}
      close={closeView()}
      toggle={toggle}
      counts={<OutsideChip outside={view.outside()} />}
    >
      <TileBoard
        boardTheme="warehouse"
        bindPointerInput={bind}
        focusOnEntry={props.active}
        boardTool={
          <WarehouseTargets
            columns={view.frame().columns}
            rows={view.frame().rows}
            targets={targets()}
            tap={tap}
          />
        }
        refusal={props.refusal}
        inputDescription={
          canClose()
            ? t`Tap a square to walk or an adjacent crate to push. Drag a crate to plan a push. Swipe or use arrow keys to step. Tap the worker to switch between close and whole views.`
            : t`Tap a square to walk or an adjacent crate to push. Drag a crate to plan a push. Swipe or use arrow keys to step.`
        }
        label={
          closeView()
            ? t`Sokoban board, close view around the worker`
            : t`Sokoban board`
        }
        testId={boardTestId}
        size="fill"
        columns={view.frame().columns}
        rows={view.frame().rows}
        tiles={view.tiles()}
        pieces={view.pieces()}
        onDirection={props.onDirection}
        onTile={tap}
      />
    </WarehouseCamera>
  );
}

function usePracticeResetFocus(
  props: Props,
  board: () => HTMLElement | undefined
) {
  createSteadyEffect(
    () => ({
      atStart: props.practiceAtStart,
      target: props.practiceAtStart && props.active ? board() : undefined,
    }),
    ({ target }, previous) => {
      if (previous?.atStart === false) target?.focus({ preventScroll: true });
    }
  );
}

function useBoardCamera(props: Props) {
  const cue = useUiCue();
  const [chosen, setChosen] = createSignal<boolean | undefined>(undefined);
  const closer = () => chosen() ?? props.preference === 'closer';
  const large = () => props.board.width > 8 || props.board.height > 8;
  const [smallCells, setSmallCells] = createSignal(true);
  const canClose = () =>
    large() && (smallCells() || closer() || props.preference === 'closer');
  const closeView = () => large() && closer();
  const view = createView(props, closeView);
  const { worker, targets } = useTargets(view, props, closeView, canClose);
  const toggle = () => {
    if (!canClose()) return;
    setChosen(!closeView());
    cue('tick');
  };
  const tap = (index: number) => {
    if (index !== worker()) props.onTile(view.indexInBoard(index));
    else toggle();
  };
  const gestures = useWarehouseGestures({
    puzzle: () => props.board,
    drag: (from, to) =>
      props.onDrag?.(view.indexInBoard(from), view.indexInBoard(to)) ?? false,
    columns: () => view.frame().columns,
    rows: () => view.frame().rows,
    step: (direction) => props.onDirection(direction),
    tap,
  });
  const [element, setElement] = createSignal<HTMLElement>();
  usePracticeResetFocus(props, element);
  function bind(board: HTMLElement) {
    gestures.bind(board);
    setElement(board);
  }
  createSteadyEffect(
    () => (large() && !closeView() ? element() : undefined),
    (board) => {
      if (!board || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => {
        const boardWidth = props.board.width;
        if (entry && entry.contentRect.width > 0 && boardWidth > 0)
          setSmallCells(entry.contentRect.width / boardWidth < 44);
      });
      observer.observe(board);
      return () => observer.disconnect();
    }
  );
  return { view, bind, tap, targets, closeView, canClose, toggle };
}

/** Describe a saved puzzle, including an incomplete draft. */
export function WarehousePreview(props: { board: SokobanBoard; words: Words }) {
  const { t } = useLingui();
  return (
    <TileBoard
      boardTheme="warehouse"
      label={t`Sokoban board preview`}
      testId="sokoban-preview"
      size="fill"
      columns={props.board.width}
      rows={props.board.height}
      tiles={createSokobanTiles(props.board, props.words)(props.board)}
      pieces={sokobanPieces(props.board, props.board).map((piece) => ({
        ...piece,
        art: warehouseArt[piece.tone],
      }))}
      disabled
    />
  );
}

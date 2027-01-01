import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useUiCue } from '@platform/ui-client/theme-context';
import { CellGridBoard } from '@product/game-board-ui-client/cell-grid-board';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, merge } from 'solid-js';
import {
  type BoardMove,
  type GridPitch,
  measureGridPitch,
  paintMove,
} from './board-move';
import { BoardContacts, type BoardInput } from './contacts';
import { createSquareRenderer, type Square } from './square-policy';
import './board.css';
import './compact.css';
import './board-lessons.css';
import './board-motion.css';

const ALL_COLUMN_LABELS = [
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
] as const;
const ALL_ROW_LABELS = ['9', '8', '7', '6', '5', '4', '3', '2', '1'] as const;

function axisLabels(
  size: number,
  show: boolean
): { readonly columns: readonly string[]; readonly rows: readonly string[] } {
  assert.inRange(
    size,
    0,
    ALL_COLUMN_LABELS.length,
    'quoridor board size must fit axis labels'
  );
  if (!show) {
    const blank = Array.from({ length: size }, () => '');
    return { columns: blank, rows: blank };
  }
  return {
    columns: ALL_COLUMN_LABELS.slice(0, size),
    rows: ALL_ROW_LABELS.slice(9 - size),
  };
}

type SurfaceProps = BoardInput & {
  readonly label: string;
  readonly testId: string;
  readonly squares: readonly Square[];
  readonly hintCells?: readonly string[] | undefined;
  readonly canRotate: boolean;
  readonly canUndo: boolean;
  readonly onRotate: () => void;
  readonly onUndo: () => void;
  readonly onCancel: () => void;
  readonly revision: string;
  readonly lastMove: BoardMove | null;
  readonly preferences: {
    coordinates: () => boolean;
    replayMoves: () => boolean;
  };
  readonly syncKey: number;
  /** Why the last press changed nothing; empty when it did. */
  readonly refusal?: string | undefined;
};

function bindContacts(
  board: HTMLElement,
  contacts: BoardContacts,
  options: AddEventListenerOptions
) {
  board.addEventListener('pointerdown', (e) => contacts.down(e), options);
  board.addEventListener('pointermove', (e) => contacts.move(e), options);
  board.addEventListener('pointerup', (e) => contacts.up(e), options);
  board.addEventListener(
    'lostpointercapture',
    (e) => contacts.lost(e),
    options
  );
  board.addEventListener('pointercancel', () => contacts.cancel(), options);
  board.ownerDocument.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') contacts.cancel();
    },
    options
  );
  board.addEventListener(
    'touchend',
    (event) => {
      if (contacts.suppressClick && event.cancelable) event.preventDefault();
    },
    { ...options, passive: false }
  );
  board.addEventListener(
    'click',
    (e) => {
      if (e.detail && contacts.suppressClick) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    options
  );
  board.ownerDocument.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Node && !board.contains(event.target))
        contacts.cancel();
    },
    options
  );
  board.ownerDocument.defaultView?.addEventListener(
    'blur',
    () => contacts.cancel(),
    { ...options, capture: false }
  );
  webPageLifecycle(board.ownerDocument).onVisibility(
    () => contacts.cancel(),
    options
  );
}

function connect(board: HTMLElement, props: SurfaceProps) {
  const contacts = new BoardContacts(board, props);
  const scope = new AbortController();
  const options = { signal: scope.signal, capture: true };
  bindContacts(board, contacts, options);
  board.addEventListener(
    'pointerleave',
    (event) => {
      if (event.target === board) contacts.leave();
    },
    options
  );
  board.addEventListener(
    'contextmenu',
    (event) => {
      if (!props.canRotate || !props.interactive) return;
      event.preventDefault();
      props.onRotate();
    },
    options
  );
  let pitch: GridPitch | null = null;
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          contacts.cancel();
          pitch = measureGridPitch(board);
        });
  observer?.observe(board);
  return {
    cancel: () => contacts.cancel(),
    pitch: () => pitch,
    dispose() {
      scope.abort();
      contacts.cancel();
      observer?.disconnect();
    },
  };
}

function usePositionHost(props: SurfaceProps) {
  const [host, setHost] = createSignal<HTMLDivElement>();
  let controls: ReturnType<typeof connect> | undefined;
  createSteadyEffect(host, (element) => {
    const board = element?.querySelector<HTMLElement>(
      '[data-board-theme="quoridor"]'
    );
    if (!element || !board) return;
    controls = connect(board, props);
    return () => controls?.dispose();
  });
  createSteadyEffect(
    () => [
      props.revision,
      props.syncKey,
      props.interactive,
      props.tool,
      props.direct,
      props.reach,
    ],
    () => controls?.cancel()
  );
  createSteadyEffect(
    () =>
      [
        host(),
        props.preferences.replayMoves() ? props.lastMove : null,
        props.dimension ?? 9,
      ] as const,
    ([element, move, dimension]) =>
      element && move
        ? paintMove(element, move, dimension, controls?.pitch())
        : undefined
  );
  return setHost;
}

function createGridLabels(input: SurfaceProps) {
  return createMemo(() =>
    axisLabels(input.dimension ?? 9, input.preferences.coordinates())
  );
}

function createGridCells(input: SurfaceProps) {
  const render = createSquareRenderer();
  return createMemo(() => {
    const cells = input.squares.map(render);
    if (!input.hintCells?.length) return cells;
    const marked = new Set(input.hintCells);
    return cells.map((cell) => {
      const square =
        cell.emphasis === 'recent'
          ? { ...cell, emphasis: 'none' as const }
          : cell;
      return marked.has(square.id)
        ? { ...square, outlined: true, label: t`${square.label}, hint area` }
        : square;
    });
  });
}

/** Binds dragging and wall placement to the Quoridor board inside it, and animates each new move. */
export function QuoridorPosition(input: SurfaceProps): JSX.Element {
  const cue = useUiCue();
  const gameCues = useGameCuePort();
  const cells = createGridCells(input);
  const props = merge(input, {
    onDrop(cell: string) {
      if (input.tool !== 'move') cue('choose');
      input.onDrop(cell);
    },
    onPawnLift() {
      input.onPawnLift?.();
      gameCues.feel?.('select');
    },
  });
  const wallKey = (key: string) => {
    if (key.toLowerCase() === 'r' && input.canRotate) {
      cue('choose');
      input.onRotate();
      return true;
    }
    if (key === 'Backspace' && input.canUndo) {
      cue('cancel');
      input.onUndo();
      return true;
    }
    if (key !== 'Escape') return false;
    input.onCancel();
    return true;
  };

  const setHost = usePositionHost(props);
  const labels = createGridLabels(input);
  return (
    <div
      data-component="QuoridorSurface"
      data-quoridor-surface=""
      ref={setHost}
    >
      <CellGridBoard
        boardTheme="quoridor"
        fill
        label={input.label}
        describedBy={`${input.testId}-wall-status`}
        testId={input.testId}
        columnLabels={labels().columns}
        rowLabels={labels().rows}
        cells={cells()}
        cellTestId={(cell) =>
          `${input.testId}-action-${cell}${input.tool === 'move' ? '' : input.tool}`
        }
        cue={input.tool === 'move' ? 'none' : 'choose'}
        onActivate={input.onDrop}
        onPreview={input.onPreview}
        onCellKey={wallKey}
        refusal={input.refusal ? { reason: input.refusal } : undefined}
      />
    </div>
  );
}

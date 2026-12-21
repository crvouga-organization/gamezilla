import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/solid/primitive';
import type { PathGridBoardProps } from '../path-grid-pointer';

function traceState(options: { board: PathGridBoardProps }) {
  return {
    disabled: options.board.disabled === true,
    available: !!options.board.onTraceStart,
  };
}

const MAX_TRACE_CELLS = 4096;

function pathCells(board: PathGridBoardProps) {
  const count = board.rows * board.columns;
  assert.nonNegativeInteger(
    count,
    'trace surface cell count must be a non-negative integer'
  );
  assert.inRange(
    count,
    0,
    MAX_TRACE_CELLS,
    'trace surface cell count exceeds bound'
  );
  return Array.from({ length: count }, (_, index) => ({
    value: String(index),
    label: board.cellLabel(index),
    index,
  }));
}

const trace = definePrimitive({
  name: 'path-grid',
  options: { board: 'value' },
  state: traceState,
  sync: traceState,
  api: (context) => {
    function writable() {
      const board = context.options().board;
      if (board.disabled || !board.onTraceStart)
        throw new Error('This path is read-only.');
      return board;
    }
    function index(board: PathGridBoardProps, value: unknown) {
      const cell = pathCells(board).find(
        (cell) =>
          cell.value === value || cell.index === value || cell.label === value
      );
      if (!cell) throw new Error('Choose a cell on the current board.');
      return cell.index;
    }
    return {
      cells: () => pathCells(context.options().board),
      beginPath(value: unknown) {
        const board = writable();
        board.onTraceStart?.(index(board, value));
      },
      extendPath(value: unknown) {
        const board = writable();
        board.onTraceMove?.(index(board, value));
      },
      finishPath() {
        writable().onTraceEnd?.();
      },
      cancelPath() {
        writable().onTraceCancel?.('interrupted');
      },
      clearPathAt(value: unknown) {
        const board = writable();
        if (!board.onCellKey?.('Delete', index(board, value)))
          throw new Error('This board does not clear paths.');
      },
    };
  },
  agent: {
    actions: [
      'beginPath',
      'extendPath',
      'finishPath',
      'cancelPath',
      'clearPathAt',
    ],
    items: (api) => api.cells(),
    shown: (state) => state.available,
  },
  slots: (slot) => ({ root: slot({}) }),
});

export const { Root: TraceSurface } = createParts(trace, { root: 'div' });

import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { ChessSetupBoard } from '../src/position';

const EMPTY = '8/8/8/8/8/8/8/8';

function setup() {
  const [placement, setPlacement] = createSignal(EMPTY);
  const [orientation, setOrientation] = createSignal<'black' | 'white'>(
    'white'
  );
  const [coordinates, setCoordinates] = createSignal(true);
  const [pieceSet, setPieceSet] = createSignal('carved');
  const [placementStyle, setPlacementStyle] = createSignal('inside');
  const squares: string[] = [];
  const view = renderWithI18n(() => (
    <ThemeProvider>
      <ChessSetupBoard
        testId="setup"
        pieces={placement()}
        orientation={orientation()}
        preferences={{
          coordinates,
          pieceSet,
          boardTheme: () => 'emerald',
          coordinatePlacement: placementStyle,
          legalMoves: () => true,
          lastMove: () => true,
          autoQueen: () => true,
          animation: () => 'fast',
        }}
        onSquare={(square) => squares.push(square)}
      />
    </ThemeProvider>
  ));
  return {
    ...view,
    squares,
    setPlacement,
    setOrientation,
    setCoordinates,
    setPieceSet,
    setPlacementStyle,
    square: (name: string) => view.getByRole('button', { name }),
    pieces: () =>
      parseChessBoardPaint(
        view.getByTestId(chessBoardLayerTestId('setup', 'pieces')).textContent
      ),
  };
}

test('setup follows board styles with one set of square controls', () => {
  const view = setup();
  try {
    view.setPlacement('8/8/8/8/4N3/8/8/8');
    flush();
    const board = () => view.getByTestId('setup');
    const image = () =>
      board().querySelector<HTMLElement>('[data-piece-square="e4"]')?.style
        .backgroundImage;
    const carved = image();
    expect(carved).toBeTruthy();
    view.setPieceSet('neo');
    flush();
    expect(image()).not.toBe(carved);
    view.setPieceSet('unknown');
    view.setPlacementStyle('outside-end');
    flush();
    expect(image()).toBe(carved);
    expect(board().style.getPropertyValue('--chess-sq-dark')).toBe(
      'var(--ui-color-move-good)'
    );
    expect(board().closest('[data-board-gutter="end"]')).not.toBeNull();
    expect(view.getAllByRole('button')).toHaveLength(64);
    fireEvent.click(view.square('e4, White knight'), { detail: 1 });
    expect(view.squares).toEqual(['e4']);
  } finally {
    view.unmount();
  }
});

test('an empty draft supports pointer and assistive activation, including occupied squares', () => {
  const view = setup();
  try {
    expect(view.getAllByRole('button')).toHaveLength(64);
    expect(view.pieces()).toEqual([]);
    const e4 = view.square('e4, empty');
    expect(e4.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(e4, { detail: 1 });
    expect(view.squares).toEqual(['e4']);
    view.setPlacement('q7/8/8/8/4P3/8/8/6KK');
    flush();
    expect(view.square('e4, White pawn')).toBe(e4);
    expect([...view.pieces()].sort()).toEqual(
      ['piece:wk@h1', 'piece:bq@a8', 'piece:wk@g1', 'piece:wp@e4'].sort()
    );
    fireEvent.click(view.square('a8, Black queen'), { detail: 0 });
    fireEvent.click(e4, { detail: 2 });
    expect(view.squares).toEqual(['e4', 'a8', 'e4']);
    view.setPlacement(EMPTY);
    flush();
    expect(view.pieces()).toEqual([]);
    expect(view.square('e4, empty')).toBe(e4);
  } finally {
    view.unmount();
  }
});

test('orientation changes move the painted pieces with their focusable squares and reverse arrow keys', () => {
  const view = setup();
  try {
    view.setPlacement('8/8/8/8/4N3/8/8/8');
    flush();
    const e4 = view.square('e4, White knight');
    const original = e4.style.transform;
    const board = view.getByTestId('setup');
    const piece = () =>
      board.querySelector<HTMLElement>('[data-piece-square="e4"]');
    expect(piece()?.style.transform).toBe(original);
    expect(board.querySelectorAll('text')).toHaveLength(16);
    e4.focus();
    fireEvent.keyDown(e4, { key: 'ArrowRight' });
    flush();
    const f4 = view.square('f4, empty');
    expect(document.activeElement).toBe(f4);
    fireEvent.keyDown(f4, { key: 'Enter' });
    view.setOrientation('black');
    view.setCoordinates(false);
    flush();
    expect(board.querySelectorAll('text')).toHaveLength(0);
    expect(e4.style.transform).not.toBe(original);
    expect(piece()?.style.transform).toBe(e4.style.transform);
    fireEvent.keyDown(f4, { key: 'ArrowRight' });
    flush();
    expect(document.activeElement).toBe(e4);
    expect(e4.tabIndex).toBe(0);
    fireEvent.keyDown(e4, { key: ' ' });
    fireEvent.keyDown(e4, { key: ' ', repeat: true });
    expect(view.squares).toEqual(['f4', 'e4']);
  } finally {
    view.unmount();
  }
});

import { expect, test } from 'bun:test';
import { fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch } from './study-fixture';
import { session, studyView } from './study-view';

async function workspace(kv = chessSavedKv({})) {
  const view = studyView(kv, undefined, { width: 320, height: 568 });
  await view.findByTestId('study-lines');
  const button = (name: string) => view.getByRole('button', { name });
  const click = (name: string) => {
    button(name).click();
    flush();
  };
  const square = (name: string) =>
    within(view.getByTestId('chess-setup-board')).getByRole('button', { name });
  const paint = (name: string) => {
    fireEvent.click(square(name), { detail: 1 });
    flush();
  };
  const currentFen = () => {
    view.getByTestId('study-tools').click();
    flush();
    view.tab('Import/export');
    flush();
    click('Share or import FEN');
    return view.getByRole('textbox', { name: 'Position FEN' });
  };
  return { view, button, click, square, paint, currentFen };
}

test('a cleared board needs both kings before the edited position can open in analysis', async () => {
  const { view, button, click, paint, square, currentFen } = await workspace();
  try {
    click('Edit position');
    click('Clear board');
    expect(view.getByText('Place one king of each color.')).toBeVisible();
    expect(button('Analyze position')).toBeDisabled();
    click('White pieces');
    click('White king');
    paint('e1, empty');
    expect(button('Analyze position')).toBeDisabled();
    click('White pawn');
    paint('e4, empty');
    expect(square('e4, White pawn')).toBeVisible();
    click('Black pieces');
    click('Black king');
    paint('e8, empty');
    click('Black pawn');
    paint('d4, empty');
    click('Black to move');
    click('e3');
    expect(button('Analyze position')).toBeEnabled();
    click('Analyze position');
    await view.findByText('Black to move');
    expect(currentFen()).toHaveValue('4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1');
  } finally {
    view.unmount();
  }
});

test('flipping reverses keyboard navigation without adding an edit to undo or redo', async () => {
  const { view, button, click, paint, square } = await workspace();
  try {
    click('Edit position');
    click('Eraser');
    paint('a1, White rook');
    expect(view.queryByRole('button', { name: 'White O-O-O' })).toBeNull();
    click('Flip board');
    const corner = square('a1, empty');
    corner.focus();
    fireEvent.keyDown(corner, { key: 'ArrowLeft' });
    expect(square('b1, White knight')).toHaveFocus();
    click('Undo');
    expect(square('a1, White rook')).toBeVisible();
    expect(button('White O-O-O')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Undo')).toBeDisabled();
    click('Redo');
    expect(square('a1, empty')).toBeVisible();
    expect(button('Redo')).toBeDisabled();
    click('Starting position');
    expect(square('a1, White rook')).toBeVisible();
    click('Undo');
    expect(square('a1, empty')).toBeVisible();
    paint('b1, White knight');
    expect(button('Redo')).toBeDisabled();
  } finally {
    view.unmount();
  }
});

test('closing the editor discards the draft and preserves the current move and saved line', async () => {
  const kv = chessSavedKv({});
  const saved = branch('g1f3', 'd7d5');
  const seed = await session(kv);
  seed.book.save(saved);
  flush();
  seed.close();
  const { view, click, square, currentFen } = await workspace(kv);
  try {
    await view.openTools('Analysis');

    click('1. Nf3');
    view.closeTools();
    click('Edit position');
    expect(square('f3, White knight')).toBeVisible();
    expect(square('d7, Black pawn')).toBeVisible();
    click('White to move');
    click('Clear board');
    view.getByTestId('chess-setup-close').click();
    flush();
    expect(currentFen()).toHaveValue(
      'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1'
    );
    view.tab('Analysis');
    expect(view.getByText('1... d5')).toBeVisible();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual([saved]);
  } finally {
    restored.close();
  }
});

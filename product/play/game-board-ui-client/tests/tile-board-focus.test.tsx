import { afterEach, expect, spyOn, test } from 'bun:test';
import { TileBoard } from '@product/game-board-ui-client/tile-board';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountBoard(
  id: string,
  active: boolean,
  locked = false,
  swipes = false
) {
  const [focus, setFocus] = createSignal(active);
  const [disabled, setDisabled] = createSignal(locked);
  const moves: string[] = [];
  const view = render(() => (
    <TileBoard
      label={id}
      testId={id}
      columns={1}
      rows={1}
      tiles={[{ terrain: 'open', label: 'Floor', marked: false }]}
      pieces={[]}
      focusOnEntry={focus()}
      disabled={disabled()}
      {...(swipes ? { bindPointerInput: () => undefined } : {})}
      onDirection={(direction) => moves.push(direction)}
    />
  ));
  flush();
  return { board: view.getByTestId(id), moves, setFocus, setDisabled };
}

test('only an interactive tile board with a custom gesture binding owns swipes', () => {
  const keyboard = mountBoard('keys', true);
  const gestures = mountBoard('gestures', true, false, true);
  expect(keyboard.board.hasAttribute('data-swipe-ignore')).toBe(false);
  expect(gestures.board.hasAttribute('data-swipe-ignore')).toBe(true);
  gestures.setDisabled(true);
  flush();
  expect(gestures.board.hasAttribute('data-swipe-ignore')).toBe(false);
  gestures.setDisabled(false);
  flush();
  expect(gestures.board.hasAttribute('data-swipe-ignore')).toBe(true);
});

test('a playable board accepts keyboard movement on entry without reclaiming focus on resume', () => {
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  try {
    const other = mountBoard('other', false);
    const game = mountBoard('warehouse', true);
    expect(document.activeElement).toBe(game.board);
    fireEvent.keyDown(game.board, { key: 'ArrowRight' });
    expect(game.moves).toEqual(['right']);
    other.board.focus();
    game.setFocus(false);
    flush();
    game.setFocus(true);
    flush();
    expect(document.activeElement).toBe(other.board);
    game.setDisabled(true);
    flush();
    game.setDisabled(false);
    flush();
    expect(document.activeElement).toBe(other.board);
    const messages = [...warn.mock.calls, ...error.mock.calls]
      .flat()
      .map(String);
    expect(messages.filter((m) => m.includes('STRICT_READ_UNTRACKED'))).toEqual(
      []
    );
  } finally {
    warn.mockRestore();
    error.mockRestore();
  }
});

test('an inactive or locked board cannot claim focus by becoming playable later', () => {
  const other = mountBoard('other', true);
  const inactive = mountBoard('inactive', false);
  const locked = mountBoard('locked', true, true);
  expect(document.activeElement).toBe(other.board);
  expect(locked.board.tabIndex).toBe(-1);
  inactive.setFocus(true);
  locked.setDisabled(false);
  flush();
  expect(locked.board.tabIndex).toBe(0);
  expect(document.activeElement).toBe(other.board);
});

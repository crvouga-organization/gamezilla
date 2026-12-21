import { afterEach, expect, spyOn, test } from 'bun:test';
import { TileBoard } from '@pkgs/game-board-ui-client-ts/tile-board';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountBoard(id: string, active: boolean, locked = false) {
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
      onDirection={(direction) => moves.push(direction)}
    />
  ));
  flush();
  return { board: view.getByTestId(id), moves, setFocus, setDisabled };
}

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

test('refused move observers stop when feedback is removed or the board unmounts', () => {
  const observe = spyOn(MutationObserver.prototype, 'observe');
  try {
    const [feedback, setFeedback] = createSignal('Blocked');
    const view = render(() => (
      <TileBoard
        label="Warehouse"
        testId="warehouse"
        columns={1}
        rows={1}
        tiles={[{ terrain: 'open', label: 'Floor', marked: false }]}
        pieces={[]}
        feedback={feedback()}
      />
    ));
    const currentFeedback = () => {
      flush();
      const element = view.getByText('Blocked');
      const call = observe.mock.calls.findIndex(
        ([target]) => target === element
      );
      const observer = observe.mock.contexts[call];
      if (!(observer instanceof MutationObserver))
        throw new Error('missing observer');
      observer.takeRecords();
      element.setAttribute('data-refused-move', 'left');
      expect(observer.takeRecords()).toHaveLength(1);
      return () => {
        element.removeAttribute('data-refused-move');
        expect(observer.takeRecords()).toHaveLength(0);
      };
    };
    const removed = currentFeedback();
    setFeedback('');
    flush();
    expect(view.queryByText('Blocked')).toBeNull();
    removed();
    setFeedback('Blocked');
    const unmounted = currentFeedback();
    view.unmount();
    flush();
    unmounted();
  } finally {
    observe.mockRestore();
  }
});

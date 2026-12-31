import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';

import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function mount(mode: Quoridor['mode']) {
  const { clock, timers } = createHarnessClock();
  const [game, setGame] = createSignal(newQuoridor(mode));
  const [interactive, setInteractive] = createSignal(true);
  const play = (action: string) => {
    const next = playQuoridor(game(), action);
    if (!next) throw new Error('Board submitted illegal move ' + action);
    setGame(next);
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <QuoridorBoard
          position={encodeQuoridor(game())}
          interactive={interactive()}
          testId="direct"
          orientation="white"
          sound={false}
          syncKey={0}
          setup={null}
          hand={null}
          commitment={null}
          committed={[]}
          onAction={play}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const square = (id: string) => view.getByTestId('direct-action-' + id);
  square('a9').getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
  square('i1').getBoundingClientRect = () => new DOMRect(320, 320, 40, 40);
  const contact = (x: number, y: number) => ({
    pointerId: 1,
    button: 0,
    clientX: x,
    clientY: y,
  });
  const board = view.getByTestId('direct');
  const tap = (x: number, y: number) => {
    fireEvent.pointerDown(board, contact(x, y));
    fireEvent.pointerUp(board, contact(x, y));
  };
  const place = () => fireEvent.click(view.getByTestId('direct-wall-commit'));
  return {
    view,
    square,
    game,
    play,
    tap,
    place,
    board,
    contact,
    setInteractive,
  };
}

for (const mode of ['classic', 'hill'] as const) {
  // regression: quoridor-wall-requires-toolbar
  test(
    mode + ' places either wall directly and keeps a refused crossing editable',
    () => {
      const { view, square, game, tap, place, board, contact } = mount(mode);
      expect(view.queryByTestId('direct-precise-target')).toBeNull();
      fireEvent.pointerDown(board, contact(148, 200));
      expect(square('d4').dataset['previewEdgeTop']).toBe('true');
      expect(game().actions).toEqual([]);
      fireEvent.pointerUp(board, contact(148, 200));
      expect(game().actions).toEqual([]);
      place();
      expect(game().actions).toEqual(['d4h']);
      expect(square('d4').dataset['arriving']).toBe('top');
      tap(160, 212);
      tap(160, 212);
      expect(view.getByTestId('direct-wall-status').textContent).toContain(
        'crosses'
      );
      expect(game().actions).toEqual(['d4h']);
      fireEvent.pointerDown(board, contact(160, 212));
      fireEvent.pointerMove(board, contact(240, 212));
      expect(square('f4').dataset['previewEdgeRight']).toBe('true');
      fireEvent.pointerUp(board, contact(240, 212));
      place();
      expect(view.queryByTestId('direct-wall-commit')).toBeNull();
      expect(game().actions).toEqual(['d4h', 'f4v']);
      view.unmount();
    }
  );

  test(
    mode + ' animates a received turn and leaves a watcher’s board inert',
    () => {
      const { view, square, game, tap, play, setInteractive } = mount(mode);
      expect(view.container.querySelector('[data-arriving]')).toBeNull();
      fireEvent.click(square('e2'));
      expect(square('e2').dataset['arriving']).toBe('pawn');
      setInteractive(false);
      flush();
      const next = mode === 'classic' ? 'e8' : 'a4';
      play(next);
      flush();
      expect(square('e2').dataset['arriving']).toBeUndefined();
      expect(square(next).dataset['arriving']).toBe('pawn');
      tap(148, 200);
      expect(view.queryByTestId('direct-wall-commit')).toBeNull();
      expect(game().actions).toEqual(['e2', next]);
      view.unmount();
    }
  );
}

for (const mode of ['classic', 'hill'] as const) {
  test(mode + ' keeps the visible wall on release inside tap slop', () => {
    const { view, square, board, contact, game, place } = mount(mode);
    fireEvent.pointerDown(board, contact(157, 200));
    expect(square('d4').dataset['previewWall']).toBe('h');
    fireEvent.pointerUp(board, contact(160, 203));
    expect(square('d4').dataset['previewWall']).toBe('h');
    place();
    expect(game().actions).toEqual(['d4h']);
    fireEvent.pointerDown(board, contact(160, 203));
    fireEvent.pointerCancel(board, contact(157, 200));
    expect(square('d4').dataset['previewWall']).toBeUndefined();
    expect(game().actions).toEqual(['d4h']);
    view.unmount();
  });
}

for (const mode of ['classic', 'hill'] as const) {
  // regression: quoridor-stray-tap-spends-wall
  test(mode + ' never spends a wall on a tap beside a gap', () => {
    const { view, square, game, tap, board, contact } = mount(mode);
    tap(148, 200);
    tap(148, 200);
    expect(game().actions).toEqual([]);
    expect(square('d4').dataset['previewWall']).toBe('h');
    expect(view.getByTestId('direct-wall-status').textContent).toContain(
      'Place wall to confirm'
    );
    fireEvent.click(view.getByTestId('direct-wall-cancel'));
    expect(square('d4').dataset['previewWall']).toBeUndefined();
    expect(view.queryByTestId('direct-wall-commit')).toBeNull();
    tap(148, 200);
    fireEvent.click(square('e2'));
    expect(game().actions).toEqual(['e2']);
    expect(view.queryByTestId('direct-wall-commit')).toBeNull();
    fireEvent.pointerDown(board, contact(148, 200));
    expect(view.queryByTestId('direct-wall-commit')).toBeNull();
    fireEvent.pointerCancel(board, contact(148, 200));
    view.unmount();
  });
}

test('a second finger landing on the board cannot choose a wall during a pinch', () => {
  const { board, contact, view, tap } = mount('classic');
  const second = {
    ...contact(148, 200),
    pointerType: 'touch',
    isPrimary: false,
    pointerId: 2,
  };
  fireEvent.pointerDown(board, second);
  fireEvent.pointerUp(board, second);
  expect(view.queryByTestId('direct-wall-commit')).toBeNull();
  tap(148, 200);
  expect(view.getByTestId('direct-wall-commit')).toBeTruthy();
  view.unmount();
});

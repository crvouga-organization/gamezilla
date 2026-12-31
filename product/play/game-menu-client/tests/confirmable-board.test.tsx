import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createSignal, flush } from 'solid-js';
import { confirmableBoard } from '../src/game-client';

test('the game action port receives only the confirmed choice and never a timed-out move', () => {
  const sent: string[] = [];
  const [playing, setPlaying] = createSignal(true);
  let board: GameBoardProps | undefined;
  const session = confirmableBoard(
    (props) => {
      board = props;
      return null;
    },
    () => () => 'always',
    (action) => action
  )({
    viewer: 'white',
    orientation: 'white',
    seats: [],
    position: 'start',
    get interactive() {
      return playing();
    },
    syncKey: 0,
    setup: null,
    hand: null,
    committed: [],
    commitment: null,
    testId: 'table',
    onAction: (action) => sent.push(action),
  });
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <session.Board />
    </TaskContext>
  ));
  try {
    if (!board) throw new Error('Missing board');
    board.onAction('e2e4');
    flush();
    expect(board.interactive).toBe(false);
    expect(sent).toEqual([]);
    view.getByTestId('table-cancel').click();
    flush();
    expect(board.syncKey).toBe(1);
    expect(board.interactive).toBe(true);
    board.onAction('d2d4');
    flush();
    expect(sent).toEqual([]);
    view.getByTestId('table-confirm').click();
    flush();
    expect(sent).toEqual(['d2d4']);
    board.onAction('a7a8n');
    flush();
    const confirm = view.getByTestId('table-confirm');
    setPlaying(false);
    flush();
    expect(confirm.isConnected).toBe(false);
    confirm.click();
    expect(sent).toEqual(['d2d4']);
  } finally {
    view.unmount();
  }
});

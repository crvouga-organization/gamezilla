import { afterEach, expect, mock, test } from 'bun:test';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { FINISHED, GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const answer = { ...GAME, draw: 'answer' } as const;

test('an offline final board explains how to find another opponent', () => {
  const view = mountScreen({ stage: 'playing', props: { game: GAME } });
  const board = screen.getByTestId('slot-board');
  view.set({ online: false });
  view.set({ game: FINISHED });
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Connect to find an opponent.'
  );
  view.set({ online: true });
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  expect(screen.getByTestId('slot-board')).toBe(board);
  expect(view.props().commands.newOpponent).not.toHaveBeenCalled();
});

test.each(['accept', 'decline'] as const)(
  'a draw waits for an explicit %s after reconnecting',
  (response) => {
    const view = mountScreen({ stage: 'playing', props: { game: answer } });
    const board = screen.getByTestId('slot-board');
    const button = screen.getByTestId(`multiplayer-${response}-draw`);
    const commands = view.props().commands;
    view.set({ online: false });
    const notice = screen.getByTestId('multiplayer-offline');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent(
      'Offline. Reconnect to answer the draw offer.'
    );
    expect(button).toBeDisabled();
    button.click();
    view.set({ online: true });
    expect(screen.getByTestId('slot-board')).toBe(board);
    expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
    expect(screen.getByTestId('slot-status')).toBeInTheDocument();
    expect(commands.acceptDraw).not.toHaveBeenCalled();
    expect(commands.declineDraw).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
    button.click();
    expect(commands[`${response}Draw`]).toHaveBeenCalledTimes(1);
  }
);

test('an expired offer stays gone and the board stays in place after reconnecting', () => {
  const view = mountScreen({ stage: 'playing', props: { game: answer } });
  const board = screen.getByTestId('slot-board');
  view.set({ online: false });
  view.set({ game: GAME });
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Offline. Reconnect to continue playing.'
  );
  view.set({ online: true });
  expect(screen.queryByTestId('multiplayer-accept-draw')).toBeNull();
  expect(screen.queryByTestId('multiplayer-decline-draw')).toBeNull();
  expect(screen.getByTestId('slot-board')).toBe(board);
});

test.each(['abort', 'resign'] as const)(
  '%s needs a fresh confirmation after the connection returns',
  (leave) => {
    const view = mountScreen({
      stage: 'playing',
      props: { game: { ...GAME, leave }, confirming: leave },
    });
    const confirm = screen.getByTestId('multiplayer-confirm');
    view.set({ online: false });
    expect(
      screen.getByText('Offline. Reconnect to confirm.')
    ).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    expect(screen.getByTestId('multiplayer-cancel')).toBeEnabled();
    confirm.click();
    view.set({ online: true });
    expect(view.props().onConfirm).not.toHaveBeenCalled();
    expect(confirm).toBeEnabled();
    confirm.click();
    expect(view.props().onConfirm).toHaveBeenCalledTimes(1);
  }
);

test('an opponent ending the game during a disconnect makes the old confirmation harmless', () => {
  const view = mountScreen({
    stage: 'playing',
    props: { confirming: 'resign' },
  });
  view.set({ online: false });
  view.set({ game: FINISHED });
  view.setStage('finished');
  view.set({ online: true });
  const confirm = screen.getByTestId('multiplayer-confirm');
  expect(confirm).toBeDisabled();
  expect(screen.getByText('This game has ended.')).toBeInTheDocument();
  confirm.click();
  expect(view.props().onConfirm).not.toHaveBeenCalled();
  screen.getByTestId('multiplayer-cancel').click();
  expect(view.props().onCloseConfirm).toHaveBeenCalledTimes(1);
  view.set({ confirming: null });
  expect(screen.getByTestId('game-result-close')).toBeInTheDocument();
});

test('a failed resignation cannot be retried offline', async () => {
  const onConfirm = mock(() => Promise.reject(new Error('Not received')));
  const view = mountScreen({
    stage: 'playing',
    props: { confirming: 'resign', onConfirm },
  });
  screen.getByTestId('multiplayer-confirm').click();
  await Promise.resolve();
  await Promise.resolve();
  flush();
  expect(screen.getByTestId('multiplayer-confirm-error')).toBeInTheDocument();
  view.set({ online: false });
  screen.getByTestId('multiplayer-confirm').click();
  await Promise.resolve();
  await Promise.resolve();
  flush();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(
    screen.getByText('Offline. Reconnect to confirm.')
  ).toBeInTheDocument();
});

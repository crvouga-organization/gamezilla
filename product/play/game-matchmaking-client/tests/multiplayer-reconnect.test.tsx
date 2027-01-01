import { afterEach, expect, mock, test } from 'bun:test';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { FINISHED, GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const answer = { ...GAME, draw: 'answer' } as const;

test.each([320, 1440])('at %ipx a draw answer keeps board tools and the confirmed exit in Game menu', (width) => {
  const view = mountScreen({ stage: 'playing', width });
  const board = screen.getByTestId('slot-board');
  const commands = view.props().commands;
  for (const players of [2, 4]) {
    view.set({ game: { ...answer, players, drawVotes: { agreed: players / 2, total: players } } });
    const menu = screen.getByRole('button', { name: 'Game menu' });
    expect(screen.getByRole('button', { name: 'Accept the multiplayer draw' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decline the multiplayer draw' })).toBeEnabled();
    expect(screen.queryByTestId('multiplayer-leave-now')).toBeNull();
    expect(screen.queryByTestId('multiplayer-resign')).toBeNull();
    expect(screen.queryByTestId('multiplayer-flip-board')).toBeNull();
    menu.click();
    flush();
    expect(screen.getByTestId('multiplayer-flip-board')).toBeEnabled();
    screen.getByTestId('multiplayer-resign').click();
    expect(commands.ask).toHaveBeenCalledWith('resign');
    expect(view.props().onConfirm).not.toHaveBeenCalled();
    screen.getByTestId('multiplayer-commands-close').click();
    flush();
    screen.getByTestId('multiplayer-decline-draw').click();
    view.set({ game: GAME });
    expect(screen.queryByTestId('multiplayer-accept-draw')).toBeNull();
    expect(screen.getByRole('button', { name: 'Resign the multiplayer game' })).toBeEnabled();
    expect(screen.getByTestId('slot-board')).toBe(board);
  }
  expect(commands.declineDraw).toHaveBeenCalledTimes(2);
});

test('review keeps its board and replaces a stale turn with the connection status', () => {
  const view = mountScreen({ stage: 'playing' });
  screen.getByTestId('multiplayer-open-commands').click();
  screen.getByTestId('multiplayer-open-moves').click();
  flush();
  const board = screen.getByTestId('slot-board');
  const steps = screen.getByTestId('multiplayer-moves');
  view.set({ online: false });
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Offline. Reconnect to continue playing.'
  );
  expect(screen.queryByTestId('slot-status')).toBeNull();
  view.set({ online: true });
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  expect(screen.getByTestId('slot-status')).toBeVisible();
  expect(screen.getByTestId('slot-board')).toBe(board);
  expect(screen.getByTestId('multiplayer-moves')).toBe(steps);
});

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

test.each(['abort', 'resign'] as const)(
  'losing device control prevents an open %s confirmation from committing',
  (leave) => {
    const view = mountScreen({
      stage: 'playing',
      props: { game: { ...GAME, leave }, confirming: leave },
    });
    const confirm = screen.getByTestId('multiplayer-confirm');
    view.set({ devicePending: true });
    expect(confirm).toBeDisabled();
    expect(screen.getByTestId('multiplayer-cancel')).toBeEnabled();
    confirm.click();
    view.set({ devicePending: false });
    expect(view.props().onConfirm).not.toHaveBeenCalled();
    expect(confirm).toBeEnabled();
  }
);

test('device handoff preserves board review but holds back draw, resignation and rematch commands', () => {
  const view = mountScreen({ stage: 'playing' });
  screen.getByTestId('multiplayer-open-commands').click();
  view.set({ devicePending: true });
  expect(screen.getByTestId('multiplayer-resign')).toBeDisabled();
  expect(screen.getByTestId('multiplayer-offer-draw')).toBeDisabled();
  expect(screen.getByTestId('multiplayer-flip-board')).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  screen.getByTestId('multiplayer-commands-close').click();
  view.set({ game: FINISHED });
  view.setStage('finished');
  view.advance(600);
  const result = within(screen.getByRole('dialog', { name: 'Game over' }));
  expect(result.getByTestId('multiplayer-offer-rematch')).toBeDisabled();
  expect(result.getByTestId('multiplayer-new-opponent')).toBeDisabled();
  expect(result.getByTestId('multiplayer-open-moves')).toBeEnabled();
  view.set({ devicePending: false });
  expect(result.getByTestId('multiplayer-offer-rematch')).toBeEnabled();
});

test('watching a search through a disconnect never offers control over the host’s search', () => {
  const view = mountScreen({ stage: 'searching' });
  const search = view.props().search;
  if (!search) throw new Error('missing search');
  view.set({ search: { ...search, watching: true } });
  for (const online of [true, false, true]) {
    view.set({ online });
    expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
    expect(view.container.textContent).not.toContain('until you stop it');
    expect(view.container.textContent).toContain(
      online ? 'Watching the host' : 'Reconnect to see the host'
    );
  }
});

test('the quick resign control keeps its danger intent when disabled so the command bar spacing does not shift', () => {
  const view = mountScreen({
    stage: 'playing',
    props: { game: GAME },
  });
  const resign = () => screen.getByTestId('multiplayer-leave-now');
  expect(resign().getAttribute('data-intent')).toBe('danger');
  expect(resign()).toBeEnabled();

  view.set({ online: false });
  expect(resign()).toBeDisabled();
  expect(resign().getAttribute('data-intent')).toBe('danger');
});

test('going offline keeps the status line inside a turn pill so the move strip width never shifts', () => {
  const view = mountScreen({
    stage: 'playing',
    width: 390,
    props: { game: GAME },
  });
  view.set({ online: false });
  const offline = screen.getByTestId('multiplayer-offline');
  expect(offline.closest('[data-turn-pill]')).not.toBeNull();
  expect(offline).toHaveAttribute('role', 'status');
  expect(offline).toHaveTextContent('Offline. Reconnect to continue playing.');
});

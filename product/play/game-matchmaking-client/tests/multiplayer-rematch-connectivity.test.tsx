import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { FINISHED, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

// regression: rematch-command-during-disconnection
test('rematch commands follow connectivity without losing the offered game', () => {
  const view = mountScreen({
    stage: 'finished',
    props: { game: { ...FINISHED, rematch: 'answer' } },
  });
  const dialog = screen.getByRole('dialog', { name: 'Game over' });
  const accept = within(dialog).getByTestId('multiplayer-accept-rematch');
  const decline = within(dialog).getByTestId('multiplayer-decline-rematch');
  expect(accept).not.toHaveAttribute('disabled');
  view.set({ online: false });
  expect(accept.hasAttribute('disabled')).toBe(true);
  expect(decline.hasAttribute('disabled')).toBe(true);
  for (const action of [accept, decline]) {
    expect(action).toHaveAccessibleDescription('Reconnect to use this action.');
  }
  view.set({ online: true });
  expect(within(dialog).getByTestId('multiplayer-accept-rematch')).toBe(accept);
  expect(accept).not.toHaveAttribute('disabled');
  expect(decline).not.toHaveAttribute('disabled');
  expect(accept).not.toHaveAttribute('aria-describedby');
  expect(decline).not.toHaveAttribute('aria-describedby');
  view.set({ game: FINISHED });
  const offer = within(dialog).getByTestId('multiplayer-offer-rematch');
  expect(offer).not.toHaveAttribute('disabled');
  view.set({ online: false });
  expect(offer.hasAttribute('disabled')).toBe(true);
  expect(screen.getByTestId('multiplayer-announcement')).toBeTruthy();
  expect(
    within(dialog)
      .getByTestId('multiplayer-new-opponent')
      .hasAttribute('disabled')
  ).toBe(true);
  expect(
    within(dialog)
      .getByTestId('multiplayer-open-moves')
      .hasAttribute('disabled')
  ).toBe(false);
  view.set({ online: true });
  expect(offer).not.toHaveAttribute('disabled');
  expect(
    within(dialog).getByTestId('multiplayer-new-opponent')
  ).not.toHaveAttribute('disabled');
});

test('the result explains which connection or device is needed without blocking local review', () => {
  const view = mountScreen({
    stage: 'finished',
    props: { game: FINISHED, devicePending: true, online: false },
  });
  const result = within(screen.getByRole('dialog', { name: 'Game over' }));
  const onlineActions = [
    result.getByTestId('multiplayer-new-opponent'),
    result.getByTestId('multiplayer-offer-rematch'),
    result.getByTestId('multiplayer-report'),
  ];
  for (const action of onlineActions) {
    expect(action).toBeDisabled();
    expect(action).toHaveAccessibleDescription('Reconnect to use this action.');
  }
  view.set({ online: true });
  for (const action of onlineActions) {
    expect(action).toBeDisabled();
    expect(action).toHaveAccessibleDescription(
      'This device needs control of the space to use this action.'
    );
  }
  expect(result.queryByTestId('multiplayer-flip-board')).toBeNull();
  const review = result.getByTestId('multiplayer-open-moves');
  expect(review).toBeEnabled();
  expect(review).not.toHaveAttribute('aria-describedby');
  view.set({ devicePending: false });
  for (const action of onlineActions) {
    expect(action).toBeEnabled();
    expect(action).not.toHaveAttribute('aria-describedby');
  }
  view.set({ devicePending: true, online: false });
  fireEvent.click(result.getByTestId('game-result-close'));
  const flip = screen.getByTestId('multiplayer-flip-board');
  expect(flip).toBeEnabled();
  expect(flip).not.toHaveAttribute('aria-describedby');
  fireEvent.click(flip);
  expect(view.props().commands.flip).toHaveBeenCalledTimes(1);
});

test.each([320, 390, 1440])(
  'at %ipx an incoming offer leaves replies and reporting in the dialog and keeps the board tools',
  (width) => {
    const view = mountScreen({
      stage: 'finished',
      width,
      props: { game: FINISHED },
    });
    const commands = view.props().commands;
    const result = within(screen.getByRole('dialog', { name: 'Game over' }));
    const controls = present(
      document.querySelector<HTMLElement>('[data-game-slot="controls"]'),
      'the final board controls'
    );
    const review = within(controls).getByTestId('multiplayer-open-moves');
    expect(review).toHaveAttribute('data-kind', 'board-tool');
    view.set({ game: { ...FINISHED, rematch: 'answer' } });
    expect(screen.queryByTestId('multiplayer-new-opponent')).toBeNull();
    expect(result.getByTestId('multiplayer-accept-rematch')).toBeEnabled();
    expect(result.getByTestId('multiplayer-decline-rematch')).toBeEnabled();
    expect(result.getByTestId('multiplayer-report')).toBeEnabled();
    const next = result.getByRole('group', { name: 'What next' });
    expect(next.contains(result.getByTestId('multiplayer-report'))).toBe(false);
    expect(result.queryByTestId('multiplayer-open-moves')).toBeNull();
    expect(result.queryByTestId('multiplayer-flip-board')).toBeNull();
    fireEvent.click(result.getByTestId('game-result-close'));
    expect(screen.getByTestId('multiplayer-open-moves')).toBe(review);
    expect(screen.getByTestId('multiplayer-flip-board')).toBeEnabled();
    expect(screen.getByTestId('multiplayer-report')).toBeEnabled();
    expect(screen.queryByTestId('multiplayer-new-opponent')).toBeNull();
    expect(commands.acceptRematch).not.toHaveBeenCalled();
    expect(commands.declineRematch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('multiplayer-decline-rematch'));
    expect(commands.declineRematch).toHaveBeenCalledTimes(1);
    view.set({ game: FINISHED });
    expect(screen.getByTestId('multiplayer-new-opponent')).toBeEnabled();
    expect(commands.newOpponent).not.toHaveBeenCalled();
  }
);

test('a four-seat vote keeps reporting separate from answering or starting a search', () => {
  const view = mountScreen({
    stage: 'finished',
    props: {
      game: {
        ...FINISHED,
        players: 4,
        rematch: 'answer',
        rematchVotes: { agreed: 2, total: 4 },
        reportable: [
          { id: 'bob', side: 'black', name: 'Bob' },
          { id: 'carol', side: 'red', name: 'Carol' },
          { id: 'dave', side: 'blue', name: 'Dave' },
        ],
      },
    },
  });
  const result = within(screen.getByRole('dialog', { name: 'Game over' }));
  expect(result.getByTestId('multiplayer-accept-rematch')).toHaveAccessibleName(
    'Accept the multiplayer rematch (2/4)'
  );
  expect(screen.queryByTestId('multiplayer-new-opponent')).toBeNull();
  fireEvent.click(result.getByRole('button', { name: 'Report unfair play' }));
  expect(screen.getByTestId('multiplayer-report-send')).toBeDisabled();
  fireEvent.click(screen.getByTestId('multiplayer-report-cancel'));
  const commands = view.props().commands;
  expect(commands.report).not.toHaveBeenCalled();
  expect(commands.acceptRematch).not.toHaveBeenCalled();
  expect(commands.declineRematch).not.toHaveBeenCalled();
  const resumed = within(screen.getByRole('dialog', { name: 'Game over' }));
  fireEvent.click(resumed.getByTestId('multiplayer-accept-rematch'));
  expect(commands.acceptRematch).toHaveBeenCalledTimes(1);
  expect(commands.newOpponent).not.toHaveBeenCalled();
});

// regression: rematch-offer-shifts-result-command-bar
test('accepting a rematch keeps its visible label concise and holds the rematch slot across offer, offered and answer', () => {
  const view = mountScreen({ stage: 'finished', props: { game: FINISHED } });
  const dialog = screen.getByRole('dialog', { name: 'Game over' });
  expect(
    within(dialog).getByRole('group', { name: 'What next' })
  ).toHaveAttribute('data-phase', 'rematch-available');

  view.set({ game: { ...FINISHED, rematch: 'offered' } });
  expect(
    within(dialog).getByRole('group', { name: 'What next' })
  ).toHaveAttribute('data-phase', 'rematch-available');

  view.set({ game: { ...FINISHED, rematch: 'answer' } });
  const accept = within(dialog).getByTestId('multiplayer-accept-rematch');
  expect(accept.textContent).toBe('Accept the multiplayer rematch');
  const hidden = accept.querySelector('.sr-only')?.textContent ?? '';
  expect(hidden).toContain('the multiplayer rematch');
  const visible = accept.textContent.replace(hidden, '').trim();
  expect(accept.textContent).toContain(visible);
  expect(visible).toBe('Accept');
  expect(
    within(dialog).getByRole('group', { name: 'What next' })
  ).toHaveAttribute('data-phase', 'answer');
});

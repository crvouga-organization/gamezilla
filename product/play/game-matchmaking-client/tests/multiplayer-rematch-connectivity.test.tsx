import { afterEach, expect, test } from 'bun:test';
import { cleanup, screen, within } from '@solidjs/testing-library';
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
  const flip = result.getByTestId('multiplayer-flip-board');
  const review = result.getByTestId('multiplayer-open-moves');
  for (const local of [flip, review]) {
    expect(local).toBeEnabled();
    expect(local).not.toHaveAttribute('aria-describedby');
  }
  flip.click();
  expect(view.props().commands.flip).toHaveBeenCalledTimes(1);
  view.set({ devicePending: false });
  for (const action of onlineActions) {
    expect(action).toBeEnabled();
    expect(action).not.toHaveAttribute('aria-describedby');
  }
});

test('review stays anchored after the changing rematch choices', () => {
  const view = mountScreen({ stage: 'finished', props: { game: FINISHED } });
  const dialog = screen.getByRole('dialog', { name: 'Game over' });
  const review = within(dialog).getByTestId('multiplayer-open-moves');
  view.set({ game: { ...FINISHED, rematch: 'answer' } });
  const opponent = within(dialog).getByTestId('multiplayer-new-opponent');
  expect(within(dialog).getByTestId('multiplayer-open-moves')).toBe(review);
  expect(opponent.compareDocumentPosition(review)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING
  );
  expect(review).toHaveAttribute('data-kind', 'board-tool');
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

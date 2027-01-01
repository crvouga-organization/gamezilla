import { afterEach, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mountFrame, playSeat, status } from './frame-fixture';
import { over, precedes, shown, stage } from './frame-place-fixture';

afterEach(cleanup);

function expectInactiveBoardControls(): HTMLElement {
  const controls = present(
    document.querySelector<HTMLElement>('[data-game-slot="controls"]'),
    'the main screen controls'
  );
  expect(controls).toHaveAttribute('inert');
  expect(controls).toHaveAttribute('aria-hidden', 'true');
  expect(within(controls).getAllByTestId('game-session-rematch')).toHaveLength(
    1
  );
  expect(
    within(controls).queryByTestId('game-session-history-stats')
  ).toBeNull();
  expect(screen.getByTestId('board-moves')).toBeTruthy();
  expect(
    controls.querySelectorAll('button[data-variant="solid"]')
  ).toHaveLength(1);
  return controls;
}

function resultPlacePart1(): void {
  // regression: shared-board-terminal-buried
  test.each([390, 1440] as const)(
    'at %ipx the result offers one rematch and a review, with history in the board menu',
    (width) => {
      let opened = 0;
      mountFrame(
        () => ({
          ...over(),
          onOpenHistory: () => {
            opened += 1;
          },
        }),
        width
      );
      const dialog = screen.getByRole('dialog', { name: 'Game over' });
      const headline = within(dialog).getByTestId(
        'game-session-result-headline'
      );
      const rematch = within(dialog).getAllByTestId('game-session-rematch');
      expect(rematch).toHaveLength(1);
      expect(stage().contains(headline)).toBe(false);
      expect(precedes(stage(), headline)).toBe(true);
      expect(
        precedes(headline, present(rematch[0], 'the rematch control'))
      ).toBe(true);
      expect(
        within(dialog).getByRole('button', { name: 'Review moves' })
      ).toBeEnabled();
      expect(
        within(dialog).queryByTestId('game-session-history-stats')
      ).toBeNull();
      expect(document.body.textContent).not.toContain('Live');
      expect(
        dialog.querySelectorAll('button[data-variant="solid"]')
      ).toHaveLength(1);
      const controls = expectInactiveBoardControls();
      fireEvent.click(within(dialog).getByTestId('game-result-close'));
      expect(controls).not.toHaveAttribute('inert');
      fireEvent.click(screen.getByRole('button', { name: 'Game history' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'History and stats' })
      );
      expect(opened).toBe(1);
    }
  );

  // regression: completed-game-outcome-reason-missing
  test('the result keeps the reason the game ended', () => {
    mountFrame(() => over());
    expect(screen.getByTestId('game-session-outcome').textContent).toContain(
      'Second side wins by resignation.'
    );
    expect(screen.getByTestId('game-session-outcome').textContent).toContain(
      'You resigned.'
    );
  });
}

function resultPlacePart2(): void {
  test('on a phone the ending is a dialog with the standings open in it', () => {
    mountFrame(() => over(), 390);
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    expect(screen.queryByTestId('game-result-overlay-details')).toBeNull();
    expect(dialog.contains(screen.getByTestId('game-session-result'))).toBe(
      true
    );
    expect(shown('game-result-overlay-dismiss')).toBe(false);
  });

  test('a player who does not host asks for a rematch like the host, or leaves', () => {
    const choices: unknown[] = [];
    mountFrame(() => ({
      ...over(),
      onChoose: async (choice) => {
        choices.push(choice);
      },
      next: { ...over().next, canCreate: false },
    }));
    const dialog = within(screen.getByRole('dialog', { name: 'Game over' }));
    fireEvent.click(dialog.getByTestId('game-session-rematch'));
    expect(choices).toEqual([{ operation: 'rematch' }]);
    expect(dialog.queryByTestId('game-session-new')).toBeNull();
    expect(dialog.getByTestId('game-session-back')).toBeVisible();
  });

  // regression: mirror-device-offers-rematch
  test('a mirroring device offers no rematch or new game, only the way back', () => {
    mountFrame(() => ({ ...over(), error: '' }));
    expect(shown('game-session-rematch')).toBe(true);
    cleanup();
    mountFrame(() => ({ ...over(), error: '' }), 390, 'vs-human', 'mirror');
    expect(shown('game-session-rematch')).toBe(false);
    expect(shown('game-session-new')).toBe(false);
    expect(shown('game-session-back')).toBe(true);
    expect(shown('game-session-review-start')).toBe(true);
  });

  test('a watcher goes back to the space or looks at the moves', () => {
    mountFrame(() => ({
      ...over(),
      viewerSide: null,
      next: {
        plays: false,
        canCreate: false,
        reviewable: true,
        rematch: null,
      },
    }));
    expect(shown('game-session-rematch')).toBe(false);
    expect(shown('game-session-back')).toBe(true);
    expect(shown('game-session-review-start')).toBe(true);
  });
}

function resultPlaceOffline(): void {
  // regression: result-buttons-move-when-the-connection-drops
  test.each(['offer', 'answer'] as const)(
    'a lost connection greys out the %s of a rematch and moves no button',
    (state) => {
      const [paused, setPaused] = createSignal(false);
      const frame = () => ({
        ...over(),
        next: {
          ...over().next,
          canCreate: false,
          rematch: { state, by: 'Guest', agreed: 1, total: 2 },
        },
      });
      mountFrame(frame, 390, 'vs-human', {
        access: () => (paused() ? 'mirror' : 'active'),
        paused,
      });
      const dialog = screen.getByRole('dialog', { name: 'Game over' });
      const buttons = () => [...dialog.querySelectorAll('button')];
      const online = buttons();
      const moves = screen.getByTestId('board-moves');
      const label = moves.getAttribute('aria-label');
      const command = within(dialog).getByTestId(
        state === 'offer'
          ? 'game-session-rematch'
          : 'game-session-accept-rematch'
      );
      expect(command).toBeEnabled();
      setPaused(true);
      flush();
      expect(buttons()).toEqual(online);
      expect(command).toBeDisabled();
      expect(screen.queryByTestId('board-moves')).toBe(moves);
      expect(moves.getAttribute('aria-label')).toBe(label);
      setPaused(false);
      flush();
      expect(buttons()).toEqual(online);
      expect(command).toBeEnabled();
    }
  );
}

function resultPlacePart3(): void {
  // regression: new-game-after-cancel
  test('New game after cancellation creates the next human table', () => {
    const choices: unknown[] = [];
    mountFrame(() => ({
      ...over(),
      onChoose: async (choice) => {
        choices.push(choice);
      },
      phase: 'cancelled' as const,
      result: null,
      status: status({ description: 'Game cancelled.', actor: 'none' }),
    }));
    expect(screen.getByTestId('game-session-result-headline').textContent).toBe(
      'The game was cancelled'
    );
    const outcome = screen.getByTestId('game-session-outcome').textContent;
    expect(outcome).toContain('Cancelled');
    expect(outcome).toContain('Nobody won; the game was stopped');
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    fireEvent.click(within(dialog).getByTestId('game-session-new'));
    expect(choices).toEqual([{ operation: 'create', mode: 'vs-human' }]);
  });
}

function resultPlacePart4(): void {
  test('a refused rematch floats over the Game over dialog as a toast, never inside it', () => {
    mountFrame(
      () => ({ ...over(), error: 'The rematch did not reach the space.' }),
      390
    );
    const refusal = screen.getByTestId('game-session-error');
    expect(refusal.textContent).toContain(
      'The rematch did not reach the space.'
    );
    expect(refusal.closest('[data-component="ToastStack"]')).not.toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    expect(dialog.contains(refusal)).toBe(false);
    expect(
      within(dialog).getByTestId('game-session-rematch').textContent
    ).toContain('Retry rematch');
  });
}

describe('the result place', () => {
  resultPlacePart1();
  resultPlacePart2();
  resultPlaceOffline();
  resultPlacePart3();
  resultPlacePart4();
});

test('a spectator keeps the multi-seat layout while the result board loads', () => {
  mountFrame(
    () => ({
      ...over(),
      table: {
        shape: 'strip',
        near: playSeat('white', 'avery'),
        others: [playSeat('black', 'jordan'), playSeat('red', 'alex')],
      },
    }),
    390
  );
  expect(screen.getByTestId('game-session-content')).toHaveAttribute(
    'data-seats-3plus',
    'true'
  );
});

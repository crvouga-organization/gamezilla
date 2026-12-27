import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { mountFrame } from './frame-fixture';
import { over } from './frame-place-fixture';

afterEach(cleanup);

test.each([390, 1440] as const)(
  'at %ipx a solo bot result leads with Play again and offers settings or Done',
  (width) => {
    const chosen: unknown[] = [];
    mountFrame(
      () => ({
        ...over(),
        onChoose: async (input) => {
          chosen.push(input);
        },
        onBack: () => {
          chosen.push('back');
        },
      }),
      width,
      'vs-bot'
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('play-bots-outcome')).toHaveTextContent(
      'You lost'
    );
    fireEvent.click(screen.getByTestId('game-show-result'));
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    expect(within(dialog).queryByTestId('game-session-rematch')).toBeNull();
    fireEvent.click(screen.getByTestId('game-result-close'));
    const actions = screen;
    expect(screen.getByTestId('game-session-rematch')).toHaveAttribute(
      'data-variant',
      'solid'
    );
    fireEvent.click(actions.getByRole('button', { name: 'Play again' }));
    fireEvent.click(actions.getByRole('button', { name: 'Game settings' }));
    fireEvent.click(actions.getByRole('button', { name: 'Done' }));
    expect(chosen).toEqual([
      { operation: 'rematch' },
      { operation: 'create', mode: 'vs-bot' },
      'back',
    ]);
  }
);

test('a second person still has to agree to a rematch', () => {
  mountFrame(
    () => ({
      ...over(),
      next: {
        ...over().next,
        rematch: { state: 'offer', by: '', total: 2, agreed: 0 },
      },
    }),
    390,
    'vs-bot'
  );
  const actions = within(screen.getByRole('dialog', { name: 'Game over' }));
  expect(actions.getByTestId('game-session-rematch').textContent).toBe(
    'Rematch'
  );
  expect(actions.getByTestId('game-session-new').textContent).toBe('New game');
});

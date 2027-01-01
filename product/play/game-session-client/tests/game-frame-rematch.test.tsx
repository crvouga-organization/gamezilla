import { afterEach, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type {
  FrameNext,
  FrameRematch,
} from '@product/game-session-client/game-frame-view-types';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mountFrame } from './frame-fixture';
import { over } from './frame-place-fixture';

afterEach(cleanup);

const asked = (changes: Partial<FrameRematch> = {}): FrameRematch => ({
  state: 'offer',
  by: '',
  agreed: 0,
  total: 2,
  ...changes,
});

function result(changes: Partial<FrameNext>) {
  const choices: unknown[] = [];
  const [next, setNext] = createSignal<Partial<FrameNext>>(changes);
  mountFrame(() => ({
    ...over(),
    onChoose: async (choice) => {
      choices.push(choice);
    },
    next: { ...over().next, ...next() },
  }));
  const dialog = () =>
    within(screen.getByRole('dialog', { name: 'Game over' }));
  return {
    choices,
    dialog,
    turn(later: Partial<FrameNext>) {
      setNext(later);
      flush();
    },
    words: () => dialog().getByTestId('game-session-rematch-status'),
    commands: () =>
      [
        ...screen
          .getByRole('dialog', { name: 'Game over' })
          .querySelectorAll<HTMLElement>(
            'button[data-testid^="game-session-"]'
          ),
      ].map((button) => button.dataset['testid']),
  };
}

const HOST = { canCreate: true } as const;
const GUEST = { canCreate: false } as const;

describe('asking for a rematch', () => {
  test.each([
    ['the host', HOST],
    ['a guest', GUEST],
  ] as const)('%s sees that both must agree, and one button', (_, seat) => {
    const view = result({ ...seat, rematch: asked() });
    expect(view.words().textContent).toBe(
      'A rematch starts when you both agree.'
    );
    fireEvent.click(view.dialog().getByTestId('game-session-rematch'));
    expect(view.choices).toEqual([{ operation: 'rematch' }]);
  });

  test('having asked, the button says so and cannot be pressed twice', () => {
    const view = result({
      ...GUEST,
      rematch: asked({ state: 'offered', by: 'You', agreed: 1 }),
    });
    const offered = view.dialog().getByTestId('game-session-rematch-offered');
    expect(offered).toBeDisabled();
    expect(offered.textContent).toContain('Rematch offered');
    expect(view.words().textContent).toBe(
      'Rematch offered. Waiting for your opponent.'
    );
    expect(view.dialog().getByTestId('game-session-back')).toBeEnabled();
  });

  test('the asked player accepts or declines, and reads who asked', () => {
    const view = result({
      ...GUEST,
      rematch: asked({ state: 'answer', by: 'jordan', agreed: 1 }),
    });
    expect(view.words().textContent).toBe('jordan offered you a rematch.');
    expect(view.commands()).toEqual([
      'game-session-accept-rematch',
      'game-session-decline-rematch',
      'game-session-review-start',
    ]);
    fireEvent.click(view.dialog().getByTestId('game-session-accept-rematch'));
    fireEvent.click(view.dialog().getByTestId('game-session-decline-rematch'));
    expect(view.choices).toEqual([
      { operation: 'rematch' },
      { operation: 'declineRematch' },
    ]);
  });
});

describe('asking at other tables', () => {
  test('a table of four counts who has agreed', () => {
    const view = result({ ...HOST, rematch: asked({ total: 4 }) });
    expect(view.words().textContent).toBe(
      'A rematch starts when all 4 players agree.'
    );
    view.turn({
      ...HOST,
      rematch: asked({ state: 'answer', by: 'jordan', agreed: 2, total: 4 }),
    });
    expect(
      view.dialog().getByTestId('game-session-accept-rematch').textContent
    ).toContain('Accept rematch (2/4)');
    expect(view.words().textContent).toBe(
      'jordan offered you a rematch. (2 of 4 agreed)'
    );
    expect(view.dialog().queryByTestId('game-session-new')).toBeNull();
    expect(
      view.dialog().queryByTestId('game-session-history-stats')
    ).toBeNull();
    expect(
      view.dialog().getByTestId('game-session-decline-rematch')
    ).toBeEnabled();
    view.turn({
      ...HOST,
      rematch: asked({ state: 'offered', by: 'You', agreed: 3, total: 4 }),
    });
    expect(view.words().textContent).toBe('Rematch offered (3 of 4 agreed).');
  });

  test('against a bot there is nobody to ask, so nothing is said about agreeing', () => {
    const view = result({ ...HOST, rematch: asked({ total: 1 }) });
    expect(
      view.dialog().queryByTestId('game-session-rematch-status')
    ).toBeNull();
    fireEvent.click(view.dialog().getByTestId('game-session-rematch'));
    expect(view.choices).toEqual([{ operation: 'rematch' }]);
  });
});

describe('a rematch that cannot happen', () => {
  test('says who declined and leads somewhere else', () => {
    const view = result({
      ...GUEST,
      rematch: asked({ state: 'declined', by: 'jordan' }),
    });
    expect(view.words().textContent).toBe('jordan declined the rematch.');
    expect(
      view.dialog().getByTestId('game-session-rematch-closed')
    ).toBeDisabled();
    expect(view.dialog().getByTestId('game-session-back')).toBeEnabled();
    view.turn({ ...HOST, rematch: asked({ state: 'declined', by: 'jordan' }) });
    fireEvent.click(view.dialog().getByTestId('game-session-new'));
    expect(view.choices).toEqual([{ operation: 'create', mode: 'vs-human' }]);
  });

  test('says who left; the host may set the table up again', () => {
    const left = asked({ state: 'left', by: 'jordan' });
    const view = result({ ...GUEST, rematch: left });
    expect(view.words().textContent).toBe(
      'jordan left the space, so not everyone can play again.'
    );
    expect(view.dialog().getByTestId('game-session-back')).toBeEnabled();
    view.turn({ ...HOST, rematch: left });
    const again = view.dialog().getByTestId('game-session-rematch');
    expect(again.textContent).toContain('Set up a rematch');
    fireEvent.click(again);
    expect(view.choices).toEqual([{ operation: 'rematch' }]);
  });
});

test.each([
  ['the host', HOST],
  ['a guest', GUEST],
] as const)(
  'every answer keeps the same number of commands and a reserved line for %s',
  (_, seat) => {
    const view = result({ ...seat, rematch: asked() });
    const before = view.commands().length;
    for (const state of ['offered', 'answer', 'declined', 'left'] as const) {
      view.turn({ ...seat, rematch: asked({ state, by: 'jordan' }) });
      expect(view.commands()).toHaveLength(before);
      expect(view.words()).toHaveAttribute('aria-live', 'polite');
      expect(
        screen
          .getByRole('dialog', { name: 'Game over' })
          .querySelectorAll('button[data-variant="solid"]').length
      ).toBe(state === 'offered' ? 0 : 1);
    }
  }
);

test('a host who only watched sets up the next game for the players', () => {
  mountFrame(() => ({
    ...over(),
    viewerSide: null,
    next: { ...over().next, rematch: null },
  }));
  const dialog = within(screen.getByRole('dialog', { name: 'Game over' }));
  expect(dialog.getByTestId('game-session-rematch').textContent).toContain(
    'Set up a rematch'
  );
  expect(dialog.getByTestId('game-session-new')).toBeVisible();
});

// regression: tournament-result-has-no-way-back
test('a tournament game leads back to the standings in one press', () => {
  let opened = 0;
  mountFrame(() => ({
    ...over(),
    result: {
      ...present(over().result, 'the finished result'),
      note: 'You earned 1 point. You are 2nd with 3 points.',
    },
    next: {
      ...over().next,
      rematch: asked(),
      standings: () => {
        opened += 1;
      },
    },
  }));
  const dialog = within(screen.getByRole('dialog', { name: 'Game over' }));
  expect(dialog.getByTestId('game-session-outcome').textContent).toContain(
    'You earned 1 point. You are 2nd with 3 points.'
  );
  expect(dialog.queryByTestId('game-session-rematch')).toBeNull();
  expect(dialog.queryByTestId('game-session-rematch-status')).toBeNull();
  fireEvent.click(dialog.getByTestId('game-session-standings'));
  expect(opened).toBe(1);
});

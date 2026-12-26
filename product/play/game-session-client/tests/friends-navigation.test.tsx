import { afterEach, expect, test } from 'bun:test';
import type { FramePhase } from '@product/game-session-client/game-frame-view-types';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const click = (id: string) =>
  fireEvent.click(screen.getByTestId('game-session-' + id));
function expectSetup(roster: HTMLElement) {
  expect(screen.getByTestId('game-session-setup-seats')).toBe(roster);
  expect(screen.queryByTestId('game-session-cancel-done')).toBeNull();
  expect(screen.queryByTestId('game-session-result-headline')).toBeNull();
  expect(
    document.querySelector('[data-component="GameBoardStage"]')
  ).toBeNull();
}

test.each(['cancelled', 'none'] as const)(
  'holds setup during %s until cancellation returns to the menu once',
  async (next) => {
    const [phase, setPhase] = createSignal<FramePhase>('configuring');
    let returned = 0;
    let finish = () => {};
    const response = new Promise<void>((resolve) => {
      finish = resolve;
    });
    mountFrame(() =>
      setupProps({
        phase: phase(),
        onChoose: async () => {
          setPhase(next);
          await response;
        },
        onBack: () => {
          returned++;
        },
      })
    );
    const roster = screen.getByTestId('game-session-setup-seats');
    click('cancel');
    click('cancel-confirm');
    flush();
    expectSetup(roster);
    expect(returned).toBe(0);
    finish();
    await waitFor(() => expect(returned).toBe(1));
    expectSetup(roster);
  }
);

test('failed setup cancellation keeps the same lobby available for retry', async () => {
  let attempts = 0;
  let returned = 0;
  mountFrame(() =>
    setupProps({
      onChoose: async () => {
        if (++attempts === 1) throw new Error('Connection lost');
      },
      onBack: () => {
        returned++;
      },
    })
  );
  const roster = screen.getByTestId('game-session-setup-seats');
  click('cancel');
  click('cancel-confirm');
  await screen.findByText(/Check your connection and try again/);
  expectSetup(roster);
  expect(returned).toBe(0);
  click('cancel-confirm');
  await waitFor(() => expect(returned).toBe(1));
  expect(attempts).toBe(2);
});

test('a game starting invalidates the old setup cancellation', () => {
  const [phase, setPhase] = createSignal<FramePhase>('configuring');
  mountFrame(() => setupProps({ phase: phase() }));
  click('cancel');
  setPhase('active');
  flush();
  expect(screen.queryByTestId('game-session-cancel-confirm')).toBeNull();
});

test('draft and joined table share the same roster until play starts', () => {
  const [phase, setPhase] = createSignal<FramePhase>('none');
  const actions: unknown[] = [];
  mountFrame(() =>
    setupProps({
      phase: phase(),
      canCreate: true,
      onChallenge: async (person, settings) => {
        actions.push({ person, settings });
        setPhase('configuring');
      },
      onChoose: async (input) => {
        actions.push(input);
        setPhase('active');
      },
    })
  );
  const roster = screen.getByTestId('game-session-setup-seats');
  expect(screen.queryByText('Create game')).toBeNull();
  expect(actions).toEqual([]);
  click('create');
  flush();
  expectSetup(roster);
  expect(actions).toHaveLength(1);
  click('start');
  flush();
  expect(screen.queryByTestId('game-session-setup-seats')).toBeNull();
  expect(actions[1]).toEqual({ operation: 'start' });
});

test('an invitation from an open draft seat uses the selected time and side', () => {
  const sent: unknown[] = [];
  const setup = hostSetup({
    seats: [
      setupSeat('black', { kind: 'open' }, 'Open', { choices: HOST_CHOICES }),
    ],
  });
  mountFrame(() =>
    setupProps({
      phase: 'none',
      setup,
      canCreate: true,
      entry: { clock: true, local: true, levels: [] },
      onChallenge: async (person, settings) => {
        sent.push({ person, settings });
      },
    })
  );
  fireEvent.click(screen.getByTestId('friend-time'));
  fireEvent.click(screen.getByTestId('friend-time-3+2'));
  click('black-choices');
  click('black-invitable');
  expect(sent).toEqual([
    {
      person: 'jordan-id',
      settings: { minutes: 3, increment: 2, local: false, inviteSide: 'black' },
    },
  ]);
});

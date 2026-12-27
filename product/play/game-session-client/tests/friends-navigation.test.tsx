import { afterEach, expect, test } from 'bun:test';
import type { FramePhase } from '@product/game-session-client/game-frame-view-types';
import { useSetupReturn } from '@product/game-session-client/setup-return';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function mountBack(
  phase: () => FramePhase,
  choose: () => Promise<void>,
  menu: () => void
) {
  const exit = createRoot((stop) => ({
    [Symbol.dispose]: stop,
    ...useSetupReturn({
      phase,
      id: () => 'room',
      snapshot: () => hostSetup(),
      choose,
      menu,
    }),
  }));
  mountFrame(() =>
    setupProps({ phase: exit.held() ? 'configuring' : phase() })
  );
  return exit;
}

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
    using exit = mountBack(
      phase,
      async () => {
        setPhase(next);
        await response;
      },
      () => {
        returned++;
      }
    );
    const roster = screen.getByTestId('game-session-setup-seats');
    const mounts = observePlayMounts();
    const pending = exit.cancel('room');
    await exit.cancel('room');
    flush();
    expectSetup(roster);
    expect(returned).toBe(0);
    finish();
    await pending;
    await waitFor(() => expect(returned).toBe(1));
    expectSetup(roster);
    expect(mounts()).toEqual([]);
  }
);

test('failed setup cancellation keeps the same lobby available for retry', async () => {
  let attempts = 0;
  let returned = 0;
  using exit = mountBack(
    () => 'configuring',
    async () => {
      if (++attempts === 1) throw new Error('Connection lost');
    },
    () => {
      returned++;
    }
  );
  const roster = screen.getByTestId('game-session-setup-seats');
  await expect(exit.cancel('room')).rejects.toThrow('Connection lost');
  expectSetup(roster);
  expect(returned).toBe(0);
  await exit.cancel('room');
  await waitFor(() => expect(returned).toBe(1));
  expect(attempts).toBe(2);
});

test('a game starting invalidates the old setup cancellation', async () => {
  const [phase, setPhase] = createSignal<FramePhase>('configuring');
  let returned = false;
  using exit = mountBack(
    phase,
    async () => {
      setPhase('active');
    },
    () => {
      returned = true;
    }
  );
  await exit.cancel('room');
  flush();
  expect(returned).toBe(false);
  expect(screen.queryByTestId('game-session-setup-seats')).toBeNull();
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

function observePlayMounts() {
  const mounts: string[] = [];
  const selector =
    '[data-component="GameBoardStage"], [data-testid="story-board"], [data-testid="game-session-result-headline"], [data-testid="game-session-outcome"], [data-testid="game-session-cancel-done"]';
  const record = (records: MutationRecord[]) => {
    for (const change of records)
      for (const node of change.addedNodes) {
        if (
          node instanceof Element &&
          (node.matches(selector) || node.querySelector(selector))
        )
          mounts.push(node.outerHTML.slice(0, 150));
      }
  };
  const observer = new MutationObserver(record);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    record(observer.takeRecords());
    observer.disconnect();
    return mounts;
  };
}

test.each([390, 1440] as const)(
  'remote setup cancellation at %i returns once without mounting play or results',
  (width) => {
    const [phase, setPhase] = createSignal<FramePhase>('configuring');
    let returns = 0;
    let sent = 0;
    mountFrame(
      () =>
        setupProps({
          phase: phase(),
          gameKey: 'room',
          onBack: () => {
            returns++;
          },
          onChoose: async () => {
            sent++;
          },
        }),
      width
    );
    const roster = screen.getByTestId('game-session-setup-seats');
    const mounts = observePlayMounts();
    expect(screen.queryByTestId('game-session-cancel')).toBeNull();
    setPhase('cancelled');
    flush();
    expect(mounts()).toEqual([]);
    expectSetup(roster);
    expect(screen.queryByTestId('game-session-cancel-confirm')).toBeNull();
    expect(returns).toBe(1);
    expect(sent).toBe(0);
  }
);

test('cancellation during live play still mounts the result', () => {
  const [phase, setPhase] = createSignal<FramePhase>('configuring');
  let returns = 0;
  mountFrame(() =>
    setupProps({
      phase: phase(),
      gameKey: 'room',
      onBack: () => {
        returns++;
      },
    })
  );
  const mounts = observePlayMounts();
  setPhase('active');
  flush();
  setPhase('cancelled');
  flush();
  expect(mounts().length).toBeGreaterThan(0);
  expect(
    screen.getByTestId('game-session-result-headline')
  ).toBeInTheDocument();
  expect(returns).toBe(0);
});

test('live cancellation still asks for confirmation, then shows the result without another step', async () => {
  const [phase, setPhase] = createSignal<FramePhase>('active');
  let sent = 0;
  mountFrame(
    () =>
      setupProps({
        phase: phase(),
        viewerSide: null,
        onChoose: async () => {
          sent++;
          setPhase('cancelled');
        },
      }),
    1440
  );
  click('cancel');
  expect(sent).toBe(0);
  click('cancel-confirm');
  expect(
    await screen.findByTestId('game-session-result-headline')
  ).toBeInTheDocument();
  expect(sent).toBe(1);
  await waitFor(() =>
    expect(screen.queryByTestId('game-session-cancel-confirm')).toBeNull()
  );
  expect(screen.queryByTestId('game-session-cancel-done')).toBeNull();
});

import { afterEach, expect, test } from 'bun:test';
import {
  ClockProvider,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MAX_SETTLE_ROUNDS,
  RESIGNATION_SYNC_DELAY_MS,
  SECONDARY_SETTLE_DELAY_MS,
  SETTLE_RETRY_BASE_MS,
  SETTLE_RETRY_MAX_MS,
  settleLeadDelayMs,
  settleRetryDelayMs,
  useDeadlineSettle,
} from '@product/game-matchmaking-client/use-deadline-settle';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

// regression: matched-resignation-stale-device-results
test.each([
  ['98523e2c-445a-4f00-86fb-e21862a503cd', 7],
  ['ee023e85-0db6-4d63-9a59-f1182cb85067', 11],
] as const)(
  'both devices recover the committed resignation of %s at revision %i',
  async (id, revision) => {
    const time = createHarnessClock();
    const initial = { ...MATCH, id, revision: 0, turn: '' };
    const winner = {
      ...initial,
      revision,
      outcome: 'black',
      reason: 'resignation',
    } as const;
    const accepted = Promise.withResolvers<void>();
    const copies: Array<() => MultiplayerGame> = [];
    const localGames = () => copies.map((read) => read());
    const requests: string[] = [];
    function Device(props: { person: string }) {
      const [stored, setStored] = createSignal<MultiplayerGame>(initial);
      copies.push(stored);
      useDeadlineSettle({
        stored,
        game: () => winner,
        online: () => true,
        settle: async () => {
          requests.push(props.person);
          await accepted.promise;
        },
        refresh: async () => {
          setStored(winner);
        },
      });
      return null;
    }
    renderMatchFrame(frameFixture(), () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <Device person="alice" />
        <Device person="bob" />
      </ClockProvider>
    ));
    flush();
    expect(requests).toEqual(['alice', 'bob']);
    time.clock.advance(5_000);
    flush();
    expect(requests).toEqual(['alice', 'bob']);
    expect(localGames()).toEqual([initial, initial]);
    accepted.resolve();
    await accepted.promise;
    await Promise.resolve();
    flush();
    expect(localGames()).toEqual([winner, winner]);
    time.clock.advance(5_000);
    flush();
    expect(requests).toEqual(['alice', 'bob']);
  }
);

test('a refreshed copy of the same unsettled result waits for the next retry', async () => {
  const time = createHarnessClock();
  const initial = { ...MATCH, turn: '' };
  const result = {
    ...initial,
    outcome: 'black',
    reason: 'resignation',
  } as const;
  const [stored, write] = createSignal<MultiplayerGame>(initial);
  const requests: string[] = [];
  function Device() {
    useDeadlineSettle({
      stored,
      game: () => result,
      online: () => true,
      settle: async (id) => {
        requests.push(id);
      },
      refresh: async () => {},
    });
    return null;
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Device />
    </ClockProvider>
  ));
  flush();
  for (let i = 0; i < 10 && time.clock.nextDueAt() === null; i++)
    await Promise.resolve();
  expect(time.clock.nextDueAt()).toBe(2000);
  write({ ...initial });
  flush();
  expect(requests).toEqual([initial.id]);
  time.clock.advance(1999);
  flush();
  expect(requests).toHaveLength(1);
  time.clock.advance(1);
  await Promise.resolve();
  flush();
  expect(requests).toEqual([initial.id, initial.id]);
  write(result);
  flush();
  time.clock.advance(5000);
  await Promise.resolve();
  expect(requests).toHaveLength(2);
});

test('returning from idle at zero refreshes the settled turn board even without room delivery', async () => {
  const time = createHarnessClock();
  const [online, connect] = createSignal(false);
  const [game, write] = createSignal<MultiplayerGame>({
    ...MATCH,
    revision: 0,
    clock_at_ms: 0,
    time_control: '5+0',
    white_ms: 300000,
    black_ms: 300000,
  });
  const requests: string[] = [];
  function Device() {
    useDeadlineSettle({
      stored: game,
      game,
      online,
      settle: async (id) => {
        requests.push(id);
      },
      refresh: async () => {
        write({ ...game(), outcome: 'aborted', turn: '' });
      },
    });
    return null;
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Device />
    </ClockProvider>
  ));
  flush();
  time.clock.advance(30000);
  flush();
  expect(requests).toEqual([]);
  connect(true);
  flush();
  await Promise.resolve();
  flush();
  expect(game().outcome).toBe('aborted');
  time.clock.advance(5000);
  flush();
  expect(requests).toEqual([MATCH.id]);
});

test('retries use bounded exponential backoff up to MAX_SETTLE_ROUNDS and stop', async () => {
  expect(settleRetryDelayMs(0)).toBe(0);
  expect(settleRetryDelayMs(1)).toBe(SETTLE_RETRY_BASE_MS);
  expect(settleRetryDelayMs(2)).toBe(4_000);
  expect(settleRetryDelayMs(3)).toBe(8_000);
  expect(settleRetryDelayMs(4)).toBe(16_000);
  expect(settleRetryDelayMs(5)).toBe(SETTLE_RETRY_MAX_MS);
  expect(settleRetryDelayMs(10)).toBe(SETTLE_RETRY_MAX_MS);

  const time = createHarnessClock();
  const initial = { ...MATCH, turn: '' };
  const result = {
    ...initial,
    outcome: 'black',
    reason: 'resignation',
  } as const;
  const [stored] = createSignal<MultiplayerGame>(initial);
  const requests: number[] = [];
  function Device() {
    useDeadlineSettle({
      stored,
      game: () => result,
      online: () => true,
      settle: async () => {
        requests.push(time.clock.now());
      },
      refresh: async () => {},
    });
    return null;
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Device />
    </ClockProvider>
  ));
  flush();
  for (let round = 0; round < MAX_SETTLE_ROUNDS + 5; round++) {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    const next = time.clock.nextDueAt();
    if (next === null) break;
    time.clock.advance(next - time.clock.now());
    flush();
  }
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(requests).toHaveLength(MAX_SETTLE_ROUNDS);
  expect(time.clock.nextDueAt()).toBeNull();
  const gaps = requests
    .slice(1, 6)
    .map((at, index) => at - (requests[index] ?? 0));
  expect(gaps).toEqual([2_000, 4_000, 8_000, 16_000, 30_000]);
});

test('pauses settle retries while visibility port is hidden and resumes when visible', async () => {
  const time = createHarnessClock();
  let visible = true;
  const listeners = new Set<() => void>();
  const visibility: VisibilityPort = {
    isVisible: () => visible,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const setVisible = (next: boolean): void => {
    visible = next;
    for (const listener of [...listeners]) listener();
  };
  const initial = { ...MATCH, turn: '' };
  const result = {
    ...initial,
    outcome: 'black',
    reason: 'resignation',
  } as const;
  const [stored] = createSignal<MultiplayerGame>(initial);
  const requests: string[] = [];
  function Device() {
    useDeadlineSettle({
      stored,
      game: () => result,
      online: () => true,
      settle: async (id) => {
        requests.push(id);
      },
      refresh: async () => {},
    });
    return null;
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility}
    >
      <Device />
    </ClockProvider>
  ));
  flush();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(requests).toHaveLength(1);

  setVisible(false);
  time.clock.advance(60_000);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(requests).toHaveLength(1);

  setVisible(true);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(requests).toHaveLength(2);
});

test('settlement follows seat order and skips stand-ins outside resignation recovery', () => {
  expect(settleLeadDelayMs(MATCH, MATCH.white_id)).toBe(0);
  expect(
    settleLeadDelayMs(
      { ...MATCH, outcome: 'black', reason: 'checkmate' },
      MATCH.white_id
    )
  ).toBe(0);
  expect(settleLeadDelayMs(MATCH, MATCH.black_id)).toBe(
    SECONDARY_SETTLE_DELAY_MS
  );
  expect(
    settleLeadDelayMs({ ...MATCH, red_id: 'carol', blue_id: 'dave' }, 'carol')
  ).toBe(SECONDARY_SETTLE_DELAY_MS * 2);
  expect(
    settleLeadDelayMs({ ...MATCH, stand_ins: 'white' }, MATCH.black_id)
  ).toBe(0);
});

test.each([true, false])(
  'resignation recovery gives the saved result time to arrive, delivery = %s',
  async (delivered) => {
    const time = createHarnessClock();
    const initial = { ...MATCH, turn: '' };
    const result = {
      ...initial,
      outcome: 'black',
      reason: 'resignation',
    } as const;
    const [stored, setStored] = createSignal<MultiplayerGame>(initial);
    const requests: string[] = [];
    function SeatedDevice(props: { person: string }) {
      useDeadlineSettle({
        stored,
        game: () => result,
        online: () => true,
        initialDelayMs: () => settleLeadDelayMs(result, props.person),
        settle: async () => {
          requests.push(props.person);
        },
        refresh: async () => {
          setStored(result);
        },
      });
      return null;
    }
    renderMatchFrame(frameFixture(), () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <SeatedDevice person={MATCH.white_id} />
        <SeatedDevice person={MATCH.black_id} />
      </ClockProvider>
    ));
    flush();
    time.clock.advance(RESIGNATION_SYNC_DELAY_MS - 1);
    flush();
    expect(requests).toEqual([]);
    if (delivered) {
      setStored(result);
      flush();
    }
    time.clock.advance(1);
    flush();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(requests).toEqual(delivered ? [] : [MATCH.white_id]);
    time.clock.advance(SECONDARY_SETTLE_DELAY_MS * 2);
    flush();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(requests).toEqual(delivered ? [] : [MATCH.white_id]);
  }
);

test('secondary seated player still settles after the stagger delay when the lead seat does not update stored state', async () => {
  const time = createHarnessClock();
  const initial = { ...MATCH, turn: '' };
  const result = {
    ...initial,
    outcome: 'black',
    reason: 'resignation',
  } as const;
  const [stored, setStored] = createSignal<MultiplayerGame>(initial);
  const requests: string[] = [];
  function SecondaryOnly() {
    useDeadlineSettle({
      stored,
      game: () => result,
      online: () => true,
      initialDelayMs: () => settleLeadDelayMs(result, MATCH.black_id),
      settle: async () => {
        requests.push(MATCH.black_id);
      },
      refresh: async () => {
        setStored(result);
      },
    });
    return null;
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SecondaryOnly />
    </ClockProvider>
  ));
  flush();
  expect(requests).toEqual([]);
  time.clock.advance(SECONDARY_SETTLE_DELAY_MS - 1);
  flush();
  expect(requests).toEqual([]);
  time.clock.advance(1);
  flush();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(requests).toEqual([MATCH.black_id]);
  expect(stored().outcome).toBe('black');
});

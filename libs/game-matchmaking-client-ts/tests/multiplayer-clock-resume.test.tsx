import { afterEach, expect, test } from 'bun:test';
import { MultiplayerClock } from '@libs/game-matchmaking-client-ts/multiplayer-clocks';
import { FirstMoveCountdown } from '@libs/game-matchmaking-client-ts/multiplayer-time-left';
import { useDeadlineSettle } from '@libs/game-matchmaking-client-ts/use-deadline-settle';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngine,
  useSyncEngineInstance,
} from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncStatusListener,
} from '@pkgs/sync-engine-client-ts/sync-status';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const live: MultiplayerGame = {
  ...MATCH,
  time_control: '5+0',
  clock_at_ms: 0,
  white_ms: 30_000,
  black_ms: 300_000,
};

function connection() {
  const listeners = new Set<SyncStatusListener>();
  let value = INITIAL_SYNC_STATUS;
  return {
    status: {
      getSnapshot: () => value,
      subscribe(listener: SyncStatusListener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    online(online: boolean) {
      value = { ...value, online };
      for (const listener of listeners) listener(value);
      flush();
    },
  };
}

function tab() {
  const listeners = new Set<() => void>();
  let visible = true;
  const time = createHarnessClock();
  let suspended = 0;
  function changeVisibility(next: boolean) {
    visible = next;
    for (const listener of listeners) listener();
    flush();
  }
  return {
    clock: { now: () => time.clock.now() + suspended },
    timers: time.timers,
    visibility: {
      isVisible: () => visible,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    background(ms: number) {
      changeVisibility(false);
      suspended += ms;
      changeVisibility(true);
    },
    advance(ms: number) {
      time.clock.advance(ms);
      flush();
    },
    subscriptions: () => listeners.size,
  };
}

function mount(initial: MultiplayerGame, first = false) {
  const time = tab();
  const link = connection();
  const [game, update] = createSignal(initial);
  const requests: string[] = [];
  function Clocks() {
    const sync = useSyncEngine();
    useDeadlineSettle({
      game,
      stored: game,
      online: () => sync.status().online,
      settle: (id) =>
        new Promise<void>((resolve) => {
          requests.push(id);

          resolve();
        }),
      refresh: () => Promise.resolve(),
    });
    return (
      <>
        <MultiplayerClock side="white" game={game()} />
        <MultiplayerClock side="black" game={game()} />
        <Show when={game().red_id}>
          <MultiplayerClock side="red" game={game()} />
          <MultiplayerClock side="blue" game={game()} />
        </Show>
        <Show when={first}>
          <FirstMoveCountdown
            game={game()}
            viewer={VIEWER}
            needsSetup={false}
          />
        </Show>
      </>
    );
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={time.visibility}
    >
      <SyncEngineProvider
        value={{ ...useSyncEngineInstance(), status: link.status }}
      >
        <Clocks />
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return { ...time, ...link, update, requests };
}

const clock = (side: string) => screen.getByTestId(`multiplayer-${side}-clock`);

test('a daily opening clock changes from a day to hours at the first minute boundary', () => {
  const day = 86_400_000;
  const view = mount({
    ...live,
    revision: 0,
    time_control: '1d',
    white_ms: day,
    black_ms: day,
  });
  expect(clock('white')).toHaveTextContent('1d');
  view.advance(59_999);
  expect(clock('white')).toHaveTextContent('1d');
  view.advance(1);
  expect(clock('white')).toHaveTextContent('23h 59m');
  expect(clock('black')).toHaveTextContent('1d');
  expect(view.requests).toEqual([]);
});

test('a suspended tab immediately catches up to live tenths and the actual deadline', () => {
  const view = mount(live);
  view.background(29_950);
  expect(clock('white')).toHaveTextContent('0:00.1');
  expect(clock('black')).toHaveTextContent('5:00');
  expect(view.requests).toEqual([]);
  view.advance(50);
  expect(clock('white').textContent).toBe('0:00');
  expect(view.requests).toEqual([live.id]);
  cleanup();
  expect(view.subscriptions()).toBe(0);
});

test('the first move timer resumes independently of the unspent game clock', () => {
  const view = mount({ ...live, revision: 0, white_ms: 300_000 }, true);
  const countdown = screen.getByTestId('multiplayer-first-move-countdown');
  expect(countdown).toHaveTextContent('Make your first move30');
  view.background(29_999);
  expect(countdown).toHaveTextContent('Make your first move1');
  expect(clock('white')).toHaveTextContent('5:00');
  expect(view.requests).toEqual([]);
  view.advance(1);
  expect(countdown).toHaveTextContent('Checking result…');
  expect(view.requests).toEqual([live.id]);
});

test('the remote seat also freezes offline and catches up on a four-seat reconnect', () => {
  const view = mount({
    ...live,
    revision: 6,
    red_id: 'carol',
    blue_id: 'dan',
    turn: 'carol',
    red_ms: 20_000,
    blue_ms: 16_000,
  });
  view.advance(12_000);
  expect(clock('red')).toHaveTextContent('0:08.0');
  view.online(false);
  view.background(10_000);
  expect(clock('red')).toHaveTextContent('0:08.0');
  expect(clock('red').closest('[role="timer"]')).toHaveAttribute(
    'data-active',
    'false'
  );
  expect(view.requests).toEqual([]);
  view.online(true);
  expect(clock('red').textContent).toBe('0:00');
  expect(clock('white')).toHaveTextContent('0:30');
  expect(clock('blue')).toHaveTextContent('0:16');
  expect(view.requests).toEqual([live.id]);
});

test('returning after the deadline requests settlement only once while pending', () => {
  const view = mount(live);
  view.background(31_000);
  expect(view.requests).toEqual([live.id]);
  expect(clock('white').textContent).toBe('0:00');
  view.background(1_000);
  expect(view.requests).toEqual([live.id]);
});

test('a newer turn replaces the offline deadline before reconnecting', () => {
  const view = mount(live);
  view.advance(29_000);
  view.online(false);
  view.background(10_000);
  expect(clock('white').textContent).toBe('0:01.0');
  view.update({
    ...live,
    turn: 'bob',
    revision: 3,
    white_ms: 500,
    clock_at_ms: 29_500,
  });
  view.online(true);
  expect(clock('white').textContent).toBe('0:00.5');
  expect(clock('black').textContent).toBe('4:51');
  view.advance(500);
  expect(clock('black').textContent).toBe('4:50');
  expect(view.requests).toEqual([]);
});

test('an authoritative pause stays frozen across a long background interval', () => {
  const view = mount({ ...live, paused_at_ms: 3_000 });
  view.background(60_000);
  expect(clock('white').textContent).toBe('0:27');
  expect(view.requests).toEqual([]);
  view.update({ ...live, clock_at_ms: 57_000 });
  flush();
  view.advance(1_000);
  expect(clock('white').textContent).toBe('0:26');
  expect(view.requests).toEqual([]);
});

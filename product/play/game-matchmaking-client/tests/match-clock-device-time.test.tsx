import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { MultiplayerClock } from '@product/game-matchmaking-client/multiplayer-clocks';
import { FirstMoveCountdown } from '@product/game-matchmaking-client/multiplayer-time-left';
import { useDeadlineSettle } from '@product/game-matchmaking-client/use-deadline-settle';
import { useMatchAbsence } from '@product/game-matchmaking-client/use-match-absence';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_AWAY_MS,
  type MatchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush, Show } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const TURN_STARTED_MS = 1_800_000_000_000;

const live: MultiplayerGame = {
  ...MATCH,
  time_control: '5+0',
  clock_at_ms: TURN_STARTED_MS,
  white_ms: 40_000,
  black_ms: 300_000,
};

const TOGETHER: MatchPresence = {
  alice: { here: true, since: TURN_STARTED_MS },
  bob: { here: true, since: TURN_STARTED_MS },
};
const BOB_LEFT: MatchPresence = {
  ...TOGETHER,
  bob: { here: false, since: TURN_STARTED_MS },
};

type Watching = Partial<
  Pick<
    Parameters<typeof useMatchAbsence>[0],
    'execution' | 'offlineSince' | 'presence'
  >
>;

type Seen = {
  readonly requests: string[];
  absence: ReturnType<typeof useMatchAbsence> | undefined;
};

function Clocks(props: {
  readonly game: MultiplayerGame;
  readonly seen: Seen;
  readonly watching?: Watching | undefined;
}) {
  useDeadlineSettle({
    game: () => props.game,
    stored: () => props.game,
    online: () => true,
    settle: async (id) => {
      props.seen.requests.push(id);
    },
    refresh: async () => {},
  });
  props.seen.absence = useMatchAbsence({
    game: () => props.game,
    myId: () => 'alice',
    presence: () => BOB_LEFT,
    execution: () => undefined,
    offlineSince: () => null,
    ...props.watching,
  });
  return (
    <>
      <MultiplayerClock side="white" game={props.game} />
      <Show when={props.game.revision === 0}>
        <FirstMoveCountdown
          game={props.game}
          viewer={VIEWER}
          needsSetup={false}
        />
      </Show>
    </>
  );
}

function mount(args: {
  readonly game: MultiplayerGame;
  readonly sinceTurnStartedMs: number;
  readonly serverAheadMs: number;
  readonly watching?: Watching;
}) {
  const time = createHarnessClock({
    startMs: TURN_STARTED_MS + args.sinceTurnStartedMs - args.serverAheadMs,
  });
  const seen: Seen = { requests: [], absence: undefined };
  const known: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    serverAheadMs: args.serverAheadMs,
  };
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider
        value={{
          ...useSyncEngineInstance(),
          status: {
            getSnapshot: () => known,
            subscribe: () => () => undefined,
          },
        }}
      >
        <Clocks game={args.game} seen={seen} watching={args.watching} />
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return {
    requests: seen.requests,
    absence: () => seen.absence?.() ?? null,
    advance(ms: number) {
      time.clock.advance(ms);
      flush();
    },
  };
}

const clock = () => screen.getByTestId('multiplayer-white-clock');

// regression: match-clock-trusts-device-time
test.each([
  ['half a minute slow', 30_000],
  ['right', 0],
  ['half a minute fast', -30_000],
])(
  'a match clock shows the time that is really left when the device is %s',
  (_, serverAheadMs) => {
    const view = mount({
      game: live,
      sinceTurnStartedMs: 15_000,
      serverAheadMs,
    });
    expect(clock()).toHaveTextContent('0:25');
    view.advance(1_000);
    expect(clock()).toHaveTextContent('0:24');
    expect(view.requests).toEqual([]);
    view.advance(23_999);
    expect(view.requests).toEqual([]);
    view.advance(1);
    expect(clock().textContent).toBe('0:00');
    expect(view.requests).toEqual([live.id]);
  }
);

test.each([
  ['half a minute slow', 30_000],
  ['half a minute fast', -30_000],
])('the first move countdown is right when the device is %s', (_, ahead) => {
  mount({
    game: { ...live, revision: 0 },
    sinceTurnStartedMs: 10_000,
    serverAheadMs: ahead,
  });
  expect(
    screen.getByTestId('multiplayer-first-move-countdown')
  ).toHaveTextContent('Make your first move20');
});

test.each([
  ['half a minute slow', 30_000],
  ['right', 0],
  ['half a minute fast', -30_000],
])(
  'shows the absence immediately and allows a claim on time when the device is %s',
  (_, serverAheadMs) => {
    const view = mount({ game: live, sinceTurnStartedMs: 0, serverAheadMs });
    expect(view.absence()).toMatchObject({
      who: 'opponent',
      brings: 'either',
      deadline: TURN_STARTED_MS + 60_000 - serverAheadMs,
      due: false,
    });
    view.advance(59_999);
    expect(view.absence()).toMatchObject({ due: false });
    view.advance(1);
    expect(view.absence()).toMatchObject({ due: true });
  }
);

test('only a draw is counted down for the side that cannot win', () => {
  const view = mount({
    game: { ...live, fen: 'fixture:bare-white' },
    sinceTurnStartedMs: 0,
    serverAheadMs: 0,
  });
  expect(view.absence()).toMatchObject({
    who: 'opponent',
    brings: 'draw',
    deadline: TURN_STARTED_MS + 60_000,
    due: false,
  });
});

test.each<[string, MatchPresence]>([
  ['before the first departure', {}],
  ['with both players known to be present', TOGETHER],
])('a disconnected device estimates its return time %s', (_when, presence) => {
  const view = mount({
    game: live,
    sinceTurnStartedMs: 20_000,
    serverAheadMs: 0,
    watching: {
      presence: () => presence,
      offlineSince: () => TURN_STARTED_MS + 10_000,
    },
  });
  expect(view.absence()).toMatchObject({
    who: 'viewer',
    brings: 'either',
    deadline: TURN_STARTED_MS + 70_000,
    due: false,
  });
});

test('an empty presence record never lets a connected device claim', () => {
  const view = mount({
    game: live,
    sinceTurnStartedMs: 90_000,
    serverAheadMs: 0,
    watching: { presence: () => ({}) },
  });
  expect(view.absence()).toBeNull();
});

test('a device that dropped after its opponent did is not counted down', () => {
  const view = mount({
    game: live,
    sinceTurnStartedMs: 20_000,
    serverAheadMs: 0,
    watching: { offlineSince: () => TURN_STARTED_MS + 10_000 },
  });
  expect(view.absence()).toBeNull();
});

test('an opponent who used up their time away is waited for a shorter time', () => {
  const view = mount({
    game: live,
    sinceTurnStartedMs: 3_000,
    serverAheadMs: 0,
    watching: {
      presence: () => ({
        ...BOB_LEFT,
        bob: {
          here: false,
          since: TURN_STARTED_MS,
          waitedMs: MATCH_AWAY_MS.allowance,
        },
      }),
    },
  });
  expect(view.absence()).toMatchObject({ deadline: TURN_STARTED_MS + 15_000 });
});

test.each([
  ['the opponent', ['black'], 'forfeit'],
  ['this player', ['white'], undefined],
  ['both players', ['white', 'black'], undefined],
] as const)(
  'a live game paused for %s counts down only to the win of who stayed',
  (_, missing, brings) => {
    const view = mount({
      game: { ...live, turn: '' },
      sinceTurnStartedMs: 5_000,
      serverAheadMs: 0,
      watching: {
        presence: () => TOGETHER,
        execution: () => ({
          epoch: 'one',
          generation: 1,
          inputGeneration: 1,
          tick: 1,
          acknowledged: {},
          phase: 'paused',
          started: true,
          missing,
          expiresAt: TURN_STARTED_MS + 30_000,
        }),
      },
    });
    expect(view.absence()?.brings).toBe(brings);
    if (brings !== undefined)
      expect(view.absence()?.deadline).toBe(TURN_STARTED_MS + 30_000);
  }
);

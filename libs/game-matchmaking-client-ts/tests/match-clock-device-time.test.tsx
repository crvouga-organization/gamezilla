import { afterEach, expect, test } from 'bun:test';
import { MultiplayerClock } from '@libs/game-matchmaking-client-ts/multiplayer-clocks';
import { FirstMoveCountdown } from '@libs/game-matchmaking-client-ts/multiplayer-time-left';
import { useDeadlineSettle } from '@libs/game-matchmaking-client-ts/use-deadline-settle';
import { useOpponentAway } from '@libs/game-matchmaking-client-ts/use-opponent-away';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngineInstance,
} from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@pkgs/sync-engine-client-ts/sync-status';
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

function mount(args: {
  readonly game: MultiplayerGame;
  readonly sinceTurnStartedMs: number;
  readonly serverAheadMs: number;
}) {
  const time = createHarnessClock({
    startMs: TURN_STARTED_MS + args.sinceTurnStartedMs - args.serverAheadMs,
  });
  const requests: string[] = [];
  const known: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    serverAheadMs: args.serverAheadMs,
  };
  function Clocks() {
    useDeadlineSettle({
      game: () => args.game,
      stored: () => args.game,
      online: () => true,
      settle: async (id) => {
        requests.push(id);
      },
      refresh: async () => {},
    });
    const opponent = useOpponentAway({
      game: () => args.game,
      myId: () => 'alice',
      presence: () => ({
        alice: { here: true, since: TURN_STARTED_MS },
        bob: { here: false, since: TURN_STARTED_MS },
      }),
      online: () => true,
    });
    return (
      <>
        <output data-testid="opponent">{opponent()}</output>
        <MultiplayerClock side="white" game={args.game} />
        <Show when={args.game.revision === 0}>
          <FirstMoveCountdown
            game={args.game}
            viewer={VIEWER}
            needsSetup={false}
          />
        </Show>
      </>
    );
  }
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
        <Clocks />
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return {
    requests,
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
  'an opponent who left is shown away, then claimable, on time when the device is %s',
  (_, serverAheadMs) => {
    const view = mount({ game: live, sinceTurnStartedMs: 0, serverAheadMs });
    const opponent = screen.getByTestId('opponent');
    expect(opponent).toHaveTextContent('here');
    view.advance(4_999);
    expect(opponent).toHaveTextContent('here');
    view.advance(1);
    expect(opponent).toHaveTextContent('away');
    view.advance(54_999);
    expect(opponent).toHaveTextContent('away');
    view.advance(1);
    expect(opponent).toHaveTextContent('claimable');
  }
);

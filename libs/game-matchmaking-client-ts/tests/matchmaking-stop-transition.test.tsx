import { afterEach, describe, expect, test } from 'bun:test';
import {
  MatchmakingPlayView,
  type MatchmakingScreenViewProps,
  MatchmakingSetupView,
} from '@libs/game-matchmaking-client-ts/matchmaking-screen-view';
import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { SpacesNavProvider } from '@libs/spaces-client-ts/spaces-nav-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { games } from '@pkgs/game-ui-client-ts/fixtures/game-ids';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const noopAsync = () => Promise.resolve(undefined);

const NOOP_COMMANDS: MatchmakingScreenViewProps['commands'] = {
  offerDraw: noopAsync,
  acceptDraw: noopAsync,
  declineDraw: noopAsync,
  offerRematch: noopAsync,
  acceptRematch: noopAsync,
  declineRematch: noopAsync,
  newOpponent: noopAsync,
  ask: () => undefined,
  flip: () => undefined,
  chooseMove: () => undefined,
  stepBack: () => undefined,
  stepForward: () => undefined,
  goToStart: () => undefined,
  returnToCurrent: () => undefined,
  copy: noopAsync,
};

function makeStopTransitionBase(
  onStop: () => Promise<void>
): Omit<MatchmakingScreenViewProps, 'stage' | 'search'> {
  return {
    title: 'Chess',
    onLeave: () => undefined,
    error: null,
    online: true,
    find: { players: 2, timed: false, timeControl: '5+0' },
    onChooseTimeControl: () => undefined,
    onFind: noopAsync,
    onStop,
    ratings: [],
    game: null,
    commands: NOOP_COMMANDS,
    confirming: null,
    manyPlayers: false,
    onConfirm: noopAsync,
    onCloseConfirm: () => undefined,
  };
}

function StopTransitionHarness(props: { readonly stopPromise: Promise<void> }) {
  const [searching, setSearching] = createSignal(true);
  const navigation = usePlayNavigation(
    () =>
      searching()
        ? {
            phase: 'searching',
            ticket: 'search-1',
            stop: () => {
              setSearching(false);
              return props.stopPromise;
            },
          }
        : { phase: 'setup' },
    { menu: () => undefined }
  );
  const match: MatchmakingScreenViewProps = {
    ...makeStopTransitionBase(() => navigation.stop()),
    get stage() {
      return searching() ? ('searching' as const) : ('idle' as const);
    },
    get search() {
      return searching()
        ? {
            players: 2,
            gameName: 'Chess',
            gameId: games.chess,
            timeControl: '5+0',
            seconds: 2,
          }
        : null;
    },
  };
  return (
    <ModeScreens
      navigation={navigation}
      setup={() => <MatchmakingSetupView match={match} />}
      play={() => <MatchmakingPlayView match={match} />}
    />
  );
}

describe('stopping matchmaking never flashes a blank screen', () => {
  test('optimistic stop shows MatchmakingSetupView immediately while stop is pending and does not remount on completion', async () => {
    const time = createHarnessClock();
    const stopGate = Promise.withResolvers<undefined>();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 900 }}>
          <SpacesNavProvider>
            <StopTransitionHarness stopPromise={stopGate.promise} />
          </SpacesNavProvider>
        </TaskContext>
      </ClockProvider>
    ));
    flush();

    expect(screen.getByTestId('multiplayer-stop')).toBeTruthy();
    fireEvent.click(screen.getByTestId('multiplayer-stop'));
    flush();

    const findWhileStopping = screen.getByTestId('multiplayer-find');
    expect(findWhileStopping).toBeTruthy();

    stopGate.resolve(undefined);
    await stopGate.promise;
    await Promise.resolve();
    flush();

    expect(screen.getByTestId('multiplayer-find')).toBe(findWhileStopping);
  });

  test('MatchmakingPlayView falls back to MatchmakingSetupView instead of blank when idle without a game', () => {
    const time = createHarnessClock();
    const match: MatchmakingScreenViewProps = {
      ...makeStopTransitionBase(noopAsync),
      stage: 'idle',
      search: null,
    };
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 900 }}>
          <MatchmakingPlayView match={match} />
        </TaskContext>
      </ClockProvider>
    ));
    flush();

    expect(screen.getByTestId('multiplayer-find')).toBeTruthy();
  });
});

import { afterEach, describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  MatchmakingPlayView,
  type MatchmakingScreenViewProps,
  MatchmakingSetupView,
} from '@product/game-matchmaking-client/matchmaking-screen-view';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { ModeScreens } from '@product/spaces-client/mode-screens';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const noopAsync = async () => undefined;

const NOOP_COMMANDS: MatchmakingScreenViewProps['commands'] = {
  offerDraw: noopAsync,
  acceptDraw: noopAsync,
  declineDraw: noopAsync,
  offerRematch: noopAsync,
  acceptRematch: noopAsync,
  declineRematch: noopAsync,
  newOpponent: noopAsync,
  report: noopAsync,
  takeSeatBack: noopAsync,
  claimWin: noopAsync,
  ask: () => undefined,
  flip: () => undefined,
  chooseMove: () => undefined,
  stepBack: () => undefined,
  stepForward: () => undefined,
  goToStart: () => undefined,
  returnToCurrent: () => undefined,
  copy: noopAsync,
};

function makeStopTransitionProps(
  searching: () => boolean
): MatchmakingScreenViewProps {
  return {
    title: 'Chess',
    get stage() {
      return searching() ? ('searching' as const) : ('idle' as const);
    },
    onLeave: () => undefined,
    error: null,
    online: true,
    find: { players: 2, timed: false, timeControl: '5+0' },
    onChooseTimeControl: () => undefined,
    onChooseStakes: () => undefined,
    onFind: noopAsync,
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
    ratings: [],
    game: null,
    commands: NOOP_COMMANDS,
    board: () => null,
    confirming: null,
    manyPlayers: false,
    onConfirm: noopAsync,
    onCloseConfirm: () => undefined,
  };
}

function StopTransitionHarness(props: {
  readonly stopPromise: Promise<void>;
  readonly register: (back: () => void) => void;
}) {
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
  props.register(navigation.back);
  const match = makeStopTransitionProps(searching);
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
    let back = () => {};
    const stopGate = Promise.withResolvers<void>();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 900 }}>
          <SpacesNavProvider>
            <StopTransitionHarness
              register={(run) => {
                back = run;
              }}
              stopPromise={stopGate.promise}
            />
          </SpacesNavProvider>
        </TaskContext>
      </ClockProvider>
    ));
    flush();

    expect(screen.getByTestId('multiplayer-waiting')).toBeTruthy();
    expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
    back();
    flush();

    const findWhileStopping = screen.getByTestId('multiplayer-find');
    expect(findWhileStopping).toBeTruthy();

    stopGate.resolve();
    await stopGate.promise;
    await Promise.resolve();
    flush();

    expect(screen.getByTestId('multiplayer-find')).toBe(findWhileStopping);
  });

  test('MatchmakingPlayView falls back to MatchmakingSetupView instead of blank when idle without a game', () => {
    const time = createHarnessClock();
    const match = makeStopTransitionProps(() => false);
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

import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type {
  ObservableQuery,
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import type {
  QueryState,
  QueryWatch,
} from '@platform/sync-engine-snapshots-client/query-state';
import { boardOnly } from '@platform/turn-game-shared/game-frame';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { useMatchmakingSearchExtras } from '@product/game-matchmaking-client/multiplayer-search-board';
import { WaitingHelpControl } from '@product/game-matchmaking-client/waiting-help-view';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import {
  type MatchmakingStatsResult,
  matchmakingStats,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import { TURN_RULES } from './match-room-fixture';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const rules = createTurnGames([
  {
    rules: TURN_RULES,
    capabilities: {
      history: { record: () => '' },
      matchmaking: {
        namespace: 'fixture/',
        clockChoices: true,
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => '',
        },
        presets: [
          { id: 'quick/3+2', name: 'Quick 8×8', position: 'turn:8' },
          { id: 'quick/5+3', name: 'Quick 10×10', position: 'turn:10' },
          { id: 'quick/10+0', name: 'Quick 8×8', position: 'turn:8' },
        ],
      },
    },
  },
]);
const presentation = presentationFixture(
  frameFixture({ createBoard: boardOnly((props) => props.position) })
);

function queueStats(
  clocks: readonly string[] | undefined,
  otherStakesSearching: number
): QueryState<MatchmakingStatsResult> {
  if (clocks === undefined) return { availability: 'reading' };
  return {
    availability: 'available',
    sync: { kind: 'synced' },
    freshness: {
      validatedAtMs: 0,
      ageMs: 0,
      sourceAsOfMs: null,
      status: 'fresh',
    },
    pendingWrites: 0,
    value: {
      onlinePlayers: 8,
      activeGames: 0,
      typicalWaitSeconds: null,
      searchingInGame: clocks.length,
      otherStakesSearching,
      searchingAt: clocks.map((timeControl) => ({ timeControl, searching: 1 })),
    },
  };
}

function mount(
  timeControl: string,
  stakes: PlayStakes,
  clocks?: readonly string[],
  options: {
    otherStakesSearching?: number;
    waitedSeconds?: () => number;
    opened?: () => void;
  } = {}
) {
  const searchAt = mock((_control: string, _stakes: PlayStakes) =>
    Promise.resolve()
  );
  function openQuery<D extends ObservableQuery>(
    def: D,
    params: QueryParams<D>
  ): QueryWatch<QueryValue<D>>;
  function openQuery(
    def: ObservableQuery,
    params: unknown
  ): QueryWatch<unknown> {
    options.opened?.();
    expect(def).toBe(matchmakingStats);
    expect(params).toEqual({ gameId: 'fixture', timeControl, stakes });
    return {
      subscribe: () => () => undefined,
      getSnapshot: () => queueStats(clocks, options.otherStakesSearching ?? 0),
    };
  }
  function Search() {
    const extras = useMatchmakingSearchExtras({
      active: () => true,
      own: () => true,
      gameId: () => 'fixture',
      rawTimeControl: () => timeControl,
      stakes: () => stakes,
      waitedSeconds:
        options.waitedSeconds ?? (() => (clocks === undefined ? 30 : 1)),
      searchAt,
    });
    return (
      <>
        {extras.watcher()}
        {extras.board()?.board}
        <WaitingHelpControl help={extras.help()} />
      </>
    );
  }
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <SyncEngineProvider value={fakeSyncEngine({ openQuery })}>
        <TurnGamesProvider rules={rules} presentations={[presentation]}>
          <Search />
        </TurnGamesProvider>
      </SyncEngineProvider>
    </TaskContext>
  ));
  flush();
  return searchAt;
}

function click(testId: string) {
  screen.getByTestId(testId).click();
  flush();
}

test('a preset and an unsupported custom increment cannot appear as ordinary clock changes', () => {
  const searchAt = mount('fixture/5+0', 'casual', [
    'fixture/quick/3+2',
    'fixture/5+1',
  ]);
  expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
  expect(searchAt).not.toHaveBeenCalled();
});

test.each(['casual', 'rated'] as const)(
  'only accepting a clock restarts the %s search with the same board',
  (stakes) => {
    const searchAt = mount('fixture/quick/3+2', stakes, [
      'fixture/3+0',
      'fixture/quick/5+0',
      'fixture/quick/5+3',
      'fixture/quick/10+0',
    ]);
    expect(screen.getByText('turn:8')).toBeVisible();
    expect(screen.getByTestId('multiplayer-while-waiting')).toHaveTextContent(
      'Try 10+0'
    );
    click('multiplayer-while-waiting');
    expect(screen.getByTestId('multiplayer-other-clock')).toHaveTextContent(
      'Search at 10+0 instead'
    );
    click('multiplayer-while-waiting-close');
    expect(searchAt).not.toHaveBeenCalled();
    click('multiplayer-while-waiting');
    click('multiplayer-other-clock');
    expect(searchAt.mock.calls).toEqual([['fixture/quick/10+0', stakes]]);
  }
);

test('the separate stakes action keeps the original preset and clock', () => {
  const searchAt = mount(
    'fixture/quick/3+2',
    'casual',
    ['fixture/quick/10+0'],
    { otherStakesSearching: 2 }
  );
  click('multiplayer-while-waiting');
  expect(screen.getByTestId('multiplayer-other-clock')).toHaveTextContent(
    '1 player is looking'
  );
  const rated = screen.getByTestId('multiplayer-other-stakes');
  expect(rated).toHaveTextContent('Switch to Rated');
  expect(rated).toHaveTextContent('2 players are looking');
  expect(rated).toHaveTextContent('counts toward your rating');
  expect(searchAt).not.toHaveBeenCalled();
  click('multiplayer-other-stakes');
  expect(searchAt.mock.calls).toEqual([['fixture/quick/3+2', 'rated']]);
});

test('a slow search without stats makes no claim about waiting players', () => {
  const searchAt = mount('fixture/5+0', 'rated');
  click('multiplayer-while-waiting');
  expect(screen.queryByTestId('multiplayer-other-clock')).toBeNull();
  expect(screen.getByTestId('multiplayer-other-stakes')).toHaveTextContent(
    'Switch to Casual'
  );
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/looking there now/);
  expect(searchAt).not.toHaveBeenCalled();
});

test('instant pairings skip queue stats and longer waits subscribe once', () => {
  const [seconds, setSeconds] = createSignal(0);
  const opened = mock(() => undefined);
  mount('fixture/quick/3+2', 'rated', ['fixture/quick/10+0'], {
    waitedSeconds: seconds,
    opened,
  });
  expect(screen.getByText('turn:8')).toBeVisible();
  expect(opened).not.toHaveBeenCalled();
  setSeconds(1);
  flush();
  expect(screen.getByTestId('multiplayer-while-waiting')).toHaveTextContent(
    'Try 10+0'
  );
  setSeconds(2);
  flush();
  expect(opened).toHaveBeenCalledTimes(1);
  setSeconds(0);
  flush();
  expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
});

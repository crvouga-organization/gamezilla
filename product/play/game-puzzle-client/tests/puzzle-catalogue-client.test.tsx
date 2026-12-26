import { afterEach, describe, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type {
  PuzzleCatalogueSource,
  PuzzleFeedCapability,
} from '@platform/turn-game-shared/game-puzzle-feed';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  CatalogueGamesScreenView,
  type CatalogueGamesScreenViewProps,
} from '@product/game-puzzle-client/catalogue-games-screen-view';
import type { CatalogueLoadCopy } from '@product/game-puzzle-client/catalogue-load-client';
import {
  type CatalogueGameClient,
  catalogueGamePath,
  createPuzzleCatalogueClient,
} from '@product/game-puzzle-client/puzzle-catalogue-client';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';

afterEach(cleanup);

function game(id: string, file: boolean) {
  const rules: GameRules = {
    id,
    recognizes: (position) => position.startsWith(`${id}:`),
    initial: () => `${id}:start`,
    play: () => null,
    replay: () => `${id}:start`,
    legal: () => [],
    canWin: () => true,
    moves: () => [],
  };
  const source: PuzzleCatalogueSource = {
    key: `${id}-file`,
    name: `${id} file`,
    acceptsHeader: () => true,
    read: () => null,
  };
  const puzzles: PuzzleFeedCapability = {
    namespace: `${id}/`,
    content: { validate: () => ({ ok: true }) },
    marks: (_position, action) => ({ from: null, to: action }),
    isCell: () => true,
    ...(file ? { source } : {}),
  };
  return { rules, capabilities: { puzzles } };
}

function copy(id: string): CatalogueLoadCopy {
  return {
    title: () => `Load ${id} puzzles`,
    subtitle: () => `Upload a missing ${id} file, then load its puzzles.`,
    sourceName: `${id} file`,
    fileLabel: () => `${id} file`,
    fileAccept: '.csv',
    fileHint: () => 'Choose a .csv file.',
  };
}

const client = (id: string): CatalogueGameClient => ({
  id,
  puzzleFeed: { catalogue: copy(id) },
});

function catalogue(
  games: readonly ReturnType<typeof game>[],
  clients: readonly CatalogueGameClient[]
) {
  return createPuzzleCatalogueClient({
    path: '/admin/puzzles',
    administration: '/admin',
    turnGames: createTurnGames(games),
    clients,
  });
}

describe('every game whose puzzles load from a file gets a loader', () => {
  test('two games each have their own loader page beside the choice of game', () => {
    const routes = catalogue(
      [game('pile', true), game('lanterns', true)],
      [client('pile'), client('lanterns')]
    ).routes;
    expect(routes?.map((route) => route.path)).toEqual([
      '/admin/puzzles',
      '/admin/puzzles/pile',
      '/admin/puzzles/lanterns',
    ]);
    for (const route of routes ?? [])
      expect(route.component).toHaveProperty('preload');
  });

  test('a game without a file, or without words for its loader, is not offered', () => {
    const routes = catalogue(
      [game('pile', true), game('lanterns', true), game('marbles', false)],
      [client('pile'), client('marbles')]
    ).routes;
    expect(routes?.map((route) => route.path)).toEqual([
      '/admin/puzzles',
      '/admin/puzzles/pile',
    ]);
  });

  test('with no game to offer only the choice of game remains', () => {
    expect(
      catalogue([game('marbles', false)], [client('marbles')]).routes?.map(
        (route) => route.path
      )
    ).toEqual(['/admin/puzzles']);
  });

  test("a game's loader page lies under the choice of game", () => {
    expect(catalogueGamePath('/admin/puzzles', 'lanterns')).toBe(
      '/admin/puzzles/lanterns'
    );
  });
});

const GAMES: CatalogueGamesScreenViewProps['games'] = [
  { id: 'pile', title: 'Load pile puzzles', caption: 'Pile file' },
  { id: 'lanterns', title: 'Load lanterns puzzles', caption: 'Lanterns file' },
];

function choice(props: Partial<CatalogueGamesScreenViewProps> = {}) {
  const onOpen = mock((_gameId: string) => undefined);
  const time = createHarnessClock();
  const initialState: CatalogueGamesScreenViewProps = {
    administration: '/admin',
    games: GAMES,
    onOpen: onOpen,
  };
  const state = mergeProps(initialState, props);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <CatalogueGamesScreenView
          administration={state.administration}
          games={state.games}
          denial={state.denial}
          onOpen={state.onOpen}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return onOpen;
}

describe('the choice of game', () => {
  test("lists every game and opens the chosen one's loader", () => {
    const onOpen = choice();
    expect(screen.getByText('Load pile puzzles')).toBeDefined();
    expect(screen.getByText('Load lanterns puzzles')).toBeDefined();
    fireEvent.click(screen.getByTestId('catalogue-game-lanterns'));
    expect(onOpen).toHaveBeenCalledWith('lanterns');
    expect(screen.queryByTestId('catalogue-games-empty')).toBeNull();
  });

  test('says so when no game loads puzzles from a file', () => {
    choice({ games: [] });
    expect(screen.getByTestId('catalogue-games-empty')).toBeDefined();
    expect(screen.queryByTestId('catalogue-game-pile')).toBeNull();
  });

  test('a person who may not load puzzles sees why, and no game', () => {
    choice({
      denial: {
        subject: 'permission',
        title: 'Only the puzzle team can load puzzles',
        dataSet: { testid: 'permission-denial', reason: 'not_granted' },
      },
    });
    expect(screen.getByTestId('permission-denial')).toBeDefined();
    expect(screen.queryByTestId('catalogue-game-pile')).toBeNull();
  });
});

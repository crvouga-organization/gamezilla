import { expect, test } from 'bun:test';
import {
  gameToStart,
  type SpaceActionGame,
  spaceQuickActions,
  startAlone,
} from '@product/spaces-client/space-home-actions';

const BOARD: SpaceActionGame = {
  id: 'board',
  title: 'Board Tactics',
  players: 2,
  actions: [
    { kind: 'puzzle-feed', screen: 'puzzle', featured: true },
    { kind: 'matchmaking', screen: 'matchmaking', featured: true },
    { kind: 'vs-bot', screen: 'vs-bot' },
    { kind: 'vs-human', screen: 'vs-human' },
    { kind: 'learn', screen: 'classroom' },
  ],
};

const RACE: SpaceActionGame = {
  id: 'race',
  title: 'Neon Trails',
  players: 2,
  actions: [
    { kind: 'matchmaking', screen: 'matchmaking', featured: true },
    { kind: 'vs-bot', screen: 'vs-bot' },
    { kind: 'vs-human', screen: 'vs-human' },
  ],
};

const CARDS: SpaceActionGame = {
  id: 'cards',
  title: 'Cards',
  players: 4,
  actions: [{ kind: 'vs-human', screen: 'vs-human' }],
};

const PATHS: SpaceActionGame = {
  id: 'paths',
  title: 'Path Finder',
  players: 1,
  actions: [{ kind: 'puzzle-packs', screen: 'puzzle-library', featured: true }],
};

const DISCS: SpaceActionGame = {
  id: 'discs',
  title: 'Discs',
  players: 2,
  actions: [{ kind: 'matchmaking', screen: 'matchmaking', featured: true }],
};

const GAMES = [BOARD, RACE, CARDS, PATHS, DISCS];

function recommended(
  present: number,
  history: readonly string[]
): readonly string[] {
  return spaceQuickActions(GAMES, present, history, (name, kind) => ({
    title: name,
    caption: kind,
  })).map((action) => action.key);
}

// regression: space-home-too-many-action-lists
test('quick actions are at most four, one per game', () => {
  expect(recommended(1, [])).toEqual([
    'paths:puzzle-library',
    'board:vs-bot',
    'race:vs-bot',
  ]);
});

test('at most two recent picks lead, never a lesson or an absent friend', () => {
  expect(
    recommended(1, [
      'board:classroom',
      'board:vs-human',
      'board:vs-bot',
      'board:matchmaking',
      'discs:matchmaking',
      'race:vs-bot',
      'gone:vs-bot',
    ])
  ).toEqual(['board:vs-bot', 'race:vs-bot', 'paths:puzzle-library']);
});

test('with others here, playing together leads', () => {
  expect(recommended(4, ['race:vs-human'])).toEqual([
    'race:vs-human',
    'cards:vs-human',
    'board:puzzle',
    'paths:puzzle-library',
  ]);
});

test('offline shortcuts keep playable history and skip online choices and private setups', () => {
  const hidden: SpaceActionGame = {
    ...BOARD,
    id: 'hidden',
    actions: [
      { kind: 'vs-bot', screen: 'vs-bot', requiresConnection: true },
      { kind: 'puzzle-packs', screen: 'packs', requiresConnection: true },
    ],
  };
  const actions = spaceQuickActions(
    [hidden, ...GAMES],
    1,
    [
      'board:matchmaking',
      'cards:vs-human',
      'hidden:packs',
      'hidden:vs-bot',
      'race:vs-bot',
    ],
    (title, caption) => ({ title, caption })
  );
  expect(actions.map((action) => action.key)).toEqual([
    'race:vs-bot',
    'paths:puzzle-library',
    'board:vs-bot',
  ]);
});

test('playing without naming a game starts the first for somebody new and the last one for everybody else', () => {
  expect(gameToStart(GAMES, [])).toEqual({
    id: 'board',
    name: 'Board Tactics',
    kind: 'computer',
  });
  expect(gameToStart(GAMES, ['race:matchmaking', 'board:vs-bot'])).toEqual({
    id: 'race',
    name: 'Neon Trails',
    kind: 'computer',
  });
  expect(gameToStart(GAMES, ['paths:puzzle-library'])).toEqual({
    id: 'paths',
    name: 'Path Finder',
    kind: 'puzzle',
  });
});

test('playing without naming a game passes over one that is gone, needs a friend or needs a connection', () => {
  const placed: SpaceActionGame = {
    id: 'placed',
    title: 'Placed Pieces',
    actions: [{ kind: 'vs-bot', screen: 'vs-bot', requiresConnection: true }],
  };
  expect(
    gameToStart(
      [placed, ...GAMES],
      [
        'gone:vs-bot',
        'not a key',
        'cards:vs-human',
        'placed:vs-bot',
        'race:vs-human',
      ]
    )?.id
  ).toBe('race');
  expect(gameToStart([placed, CARDS, DISCS], [])).toBeUndefined();
  expect(startAlone(placed)?.kind).toBe('computer');
  expect(startAlone(CARDS)).toBeUndefined();
});

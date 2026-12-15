import { expect, test } from 'bun:test';
import {
  type SpaceActionGame,
  spaceQuickActions,
} from '@libs/spaces-client-ts/space-home-actions';

const BOARD: SpaceActionGame = {
  id: 'board',
  title: 'Board Tactics',
  players: 2,
  actions: [
    { kind: 'puzzles', screen: 'puzzle', featured: true },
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

function recommended(history: readonly string[]): readonly string[] {
  return spaceQuickActions(GAMES, history, (name, kind) => ({
    title: name,
    caption: kind,
  })).map((action) => action.key);
}

// regression: space-home-too-many-action-lists
test('quick actions are at most four, one per game', () => {
  expect(recommended([])).toEqual([
    'board:puzzle',
    'race:matchmaking',
    'paths:puzzle-library',
    'discs:matchmaking',
  ]);
});

test('at most two recent picks lead, including a private game but skipping lessons', () => {
  expect(
    recommended([
      'board:classroom',
      'board:vs-human',
      'board:vs-bot',
      'board:matchmaking',
      'discs:matchmaking',
      'race:vs-bot',
      'gone:vs-bot',
    ])
  ).toEqual([
    'board:vs-human',
    'discs:matchmaking',
    'race:matchmaking',
    'paths:puzzle-library',
  ]);
});

test('recent activities lead even when other people are here', () => {
  expect(recommended(['paths:puzzle-library', 'race:vs-human'])).toEqual([
    'paths:puzzle-library',
    'race:vs-human',
    'board:puzzle',
    'discs:matchmaking',
  ]);
});

test('offline shortcuts keep playable history and skip online choices and private setups', () => {
  const hidden: SpaceActionGame = {
    ...BOARD,
    id: 'hidden',
    actions: [{ kind: 'vs-bot', screen: 'vs-bot', requiresConnection: true }],
  };
  const actions = spaceQuickActions(
    [hidden, ...GAMES],
    ['board:matchmaking', 'cards:vs-human', 'hidden:vs-bot', 'race:vs-bot'],
    (title, caption) => ({ title, caption }),
    true
  );
  expect(actions.map((action) => action.key)).toEqual([
    'race:vs-bot',
    'paths:puzzle-library',
    'board:vs-bot',
  ]);
});

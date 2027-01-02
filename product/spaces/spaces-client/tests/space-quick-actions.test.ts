import { expect, test } from 'bun:test';
import {
  decodeSpaceActionKey,
  encodeSpaceActionKey,
  gameToStart,
  recentGameForMode,
  type SpaceActionGame,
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

test('space action keys round-trip and resolve the most recent game for a mode or sub-screen', () => {
  const key = encodeSpaceActionKey('board', 'vs-bot');
  expect(decodeSpaceActionKey(key)).toEqual({
    gameId: 'board',
    screen: 'vs-bot',
  });
  expect(decodeSpaceActionKey('invalid')).toBeNull();
  expect(
    recentGameForMode(
      ['race:vs-human', 'board:puzzle-stats', 'paths:vs-bot'],
      'history',
      ['puzzle-stats']
    )
  ).toBe('board');
  expect(recentGameForMode(['race:vs-human'], 'vs-bot')).toBeNull();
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

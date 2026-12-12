import { expect, test } from 'bun:test';
import {
  type SpaceActionGame,
  spaceQuickActions,
} from '@libs/spaces-client-ts/space-home-actions';

const BOARD: SpaceActionGame = {
  id: 'board',
  title: 'Board Tactics',
  players: 2,
  motif: 'checkered',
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
  motif: 'trails',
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
  motif: 'cards',
  actions: [{ kind: 'vs-human', screen: 'vs-human' }],
};

const PATHS: SpaceActionGame = {
  id: 'paths',
  title: 'Path Finder',
  players: 1,
  motif: 'paths',
  actions: [{ kind: 'puzzle-packs', screen: 'puzzle-library', featured: true }],
};

const DISCS: SpaceActionGame = {
  id: 'discs',
  title: 'Discs',
  players: 2,
  motif: 'discs',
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
    'board:puzzle',
    'race:matchmaking',
    'paths:puzzle-library',
    'discs:matchmaking',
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
  ).toEqual([
    'board:vs-bot',
    'discs:matchmaking',
    'race:matchmaking',
    'paths:puzzle-library',
  ]);
});

test('with others here, playing together leads', () => {
  expect(recommended(4, ['race:vs-human'])).toEqual([
    'race:vs-human',
    'cards:vs-human',
    'board:puzzle',
    'paths:puzzle-library',
  ]);
});

import { expect, expectTypeOf, test } from 'bun:test';
import { defineGameClient } from '@product/game-menu-client/game-client';
import type {
  PlayableGame,
  TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { assertHarnessGame } from '@product/game-session-harness/harness-game';
import type { PuzzleFixture } from '@product/game-session-harness/known-puzzles';
import { defineGame } from '@product/game-session-shared/game-definition';
import { COUNTING_RACE_FIXTURES } from './counting-race-fixtures';
import {
  COUNTING_RACE_CLIENT,
  COUNTING_RACE_GAME,
  type COUNTING_RACE_SHARED,
  COUNTING_RACE_TURN_GAME,
} from './counting-race-game';

const { puzzles: known, ...rulesFixtures } = COUNTING_RACE_FIXTURES;
const { puzzleFeed: _part, ...clientWithoutPuzzles } = COUNTING_RACE_CLIENT;

const WITHOUT_PUZZLES = defineGame({
  ...COUNTING_RACE_TURN_GAME,
  capabilities: {
    'vs-human': {},
    'vs-bot': COUNTING_RACE_TURN_GAME.capabilities['vs-bot'],
    history: COUNTING_RACE_TURN_GAME.capabilities.history,
  },
});

const knownPuzzle = (id: string): PuzzleFixture => {
  const found = known.find((fixture) => fixture.record.id === id);
  if (found === undefined) throw new Error(`no known puzzle ${id}`);
  return found;
};

test('a game offering puzzles must name known puzzles, and a game offering none must not (type checking)', () => {
  expectTypeOf(rulesFixtures).not.toExtend<
    PlayableGame<typeof COUNTING_RACE_SHARED.capabilities>['fixtures']
  >();
  expectTypeOf({ ...rulesFixtures, puzzles: known }).not.toExtend<
    PlayableGame<typeof WITHOUT_PUZZLES.capabilities>['fixtures']
  >();
});

test('assertHarnessGame refuses a game offering puzzles without known puzzles, and known puzzles of a game offering none', () => {
  expect(() =>
    assertHarnessGame({ ...COUNTING_RACE_GAME, fixtures: rulesFixtures })
  ).toThrow(
    'counting race: a game offering puzzles names known puzzles of its own (fixtures.puzzles)'
  );
  const loose: TurnHarnessGame = {
    ...COUNTING_RACE_GAME,
    shared: WITHOUT_PUZZLES,
    client: defineGameClient({
      ...clientWithoutPuzzles,
      shared: WITHOUT_PUZZLES,
    }),
  };
  expect(() => assertHarnessGame(loose)).toThrow(
    'counting race: only a game offering puzzles names known puzzles'
  );
});

test('the known puzzles include one of two solver moves, and no two share an id', () => {
  const long = knownPuzzle('counting-race/leap-past-four');
  const short: PuzzleFixture = {
    ...long,
    record: {
      ...long.record,
      id: 'counting-race/leap-at-once',
      position: 'race:4b',
      line: ['advance', 'leap'],
    },
    solverSide: 'white',
    solution: ['leap'],
    labels: ['step 5', 'leap to 7'],
    wrongMove: { at: 1, action: 'advance' },
    refusedMove: { at: 1, action: 'retreat' },
    opponentMove: { at: 1, action: 'tortoise-advance' },
  };
  expect(() =>
    assertHarnessGame({
      ...COUNTING_RACE_GAME,
      fixtures: { ...rulesFixtures, puzzles: [short] },
    })
  ).toThrow('name a known puzzle of two solver moves or more');
  expect(() =>
    assertHarnessGame({
      ...COUNTING_RACE_GAME,
      fixtures: { ...rulesFixtures, puzzles: [long, long] },
    })
  ).toThrow('two known puzzles share an id');
});

test('every known puzzle is easier than a solver who starts, so a wrong move on it lowers the rating', () => {
  const [first, ...rest] = known;
  expect(() =>
    assertHarnessGame({
      ...COUNTING_RACE_GAME,
      fixtures: {
        ...rulesFixtures,
        puzzles: [
          { ...first, record: { ...first.record, rating: 1500 } },
          ...rest,
        ],
      },
    })
  ).toThrow(
    `counting race: the known puzzle ${first.record.id} is rated 1500, not below the 1500 a solver starts with`
  );
});

test('the reference game keeps the contract', () => {
  expect(assertHarnessGame(COUNTING_RACE_GAME)).toBe(COUNTING_RACE_GAME);
});

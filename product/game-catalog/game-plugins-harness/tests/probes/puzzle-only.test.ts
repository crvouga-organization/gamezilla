import { expect, test } from 'bun:test';
import { offeredGameChoices } from '@product/game-session-harness/game-navigation';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { assertHarnessGame } from '@product/game-session-harness/harness-game';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import {
  leavePuzzleForGameChoices,
  openGamePuzzles,
} from '@product/game-session-harness/puzzle-screen';
import {
  capabilitiesOf,
  sharedSpecificationNeeds,
} from '@product/game-plugins-harness/game-conformance';
import { startSpace } from '@product/spaces-harness/space-actions';
import { refusals } from '../reference-game/faulty-game';
import {
  areasOf,
  inheritedCodeSuites,
  inheritedSpecifications,
} from './probe-verdict';
import { PUZZLE_ONLY_GAME } from './puzzle-only-game';
import { SOLO_COUNT_GAME } from './solo-count-game';

const GAME = PUZZLE_ONLY_GAME;

test('a game offering only puzzles keeps every law and is bound for rules and puzzles alone', async () => {
  expect([...refusals(GAME).keys()]).toEqual([]);
  expect(areasOf(GAME)).toEqual({
    bound: ['rules', 'puzzles'],
    unsupported: ['simulation', 'vs-human', 'vs-bot', 'matchmaking', 'history'],
  });
  const specifications = inheritedSpecifications(GAME);
  expect(specifications).toContain('product/play/specs/puzzle-play.feature');
  for (const uri of specifications)
    expect(capabilitiesOf(sharedSpecificationNeeds(uri))).toEqual(['puzzles']);
  const suites = await inheritedCodeSuites(GAME);
  expect(suites).toContain('conformance/puzzles/puzzle-session');
  expect(suites).toContain('conformance/rules/game-rules');
  expect(
    suites.filter((id) => !/^conformance\/(rules|puzzles)\//.test(id))
  ).toEqual([]);
});

const SYSTEM = gameSystem('puzzle-only', [GAME], { knownPuzzles: true });

test('a space offers a puzzle-only game exactly its puzzles, played on the shared puzzle screen', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', GAME.shared.id);
  await s.apply(solveKnownPuzzle, 'alice', GAME.shared.id);
  await s.apply(leavePuzzleForGameChoices, 'alice');
  expect(await s.read(offeredGameChoices, 'alice')).toEqual([
    'puzzle',
    'stats',
  ]);
}, 120_000);

test('a puzzle with no opponent is checked with every line move belonging to its solver', () => {
  expect(() => assertHarnessGame(SOLO_COUNT_GAME)).not.toThrow();
});

test('a one-person puzzle keeps every applicable law', () => {
  expect([...refusals(SOLO_COUNT_GAME).keys()]).toEqual([]);
});

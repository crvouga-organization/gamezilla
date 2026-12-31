import { expect, test } from 'bun:test';
import {
  capabilitiesOf,
  sharedSpecificationNeeds,
} from '@product/game-plugins-harness/shared-specifications';
import {
  goBackInGame,
  offeredGameChoices,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { assertHarnessGame } from '@product/game-session-harness/harness-game';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import { puzzleStarts } from '@product/game-session-harness/puzzle-records';
import {
  goBackToPuzzleFeed,
  leavePuzzleForGameChoices,
  openPuzzleFeed,
} from '@product/game-session-harness/puzzle-screen';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import { present } from '../present-value';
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

test('a puzzle-only game offers the feed, challenges and stats together', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(startSpace, 'alice');
  await s.apply(openPuzzleFeed, 'alice', GAME.shared.id);
  await s.apply(solveKnownPuzzle, 'alice', GAME.shared.id);
  await s.apply(leavePuzzleForGameChoices, 'alice');
  expect(await s.read(offeredGameChoices, 'alice')).toEqual([
    'puzzle',
    'puzzle-sprint',
    'puzzle-survival',
    'stats',
  ]);
}, 120_000);

test('each challenge opens directly for the host and Back returns to the game menu', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  await s.apply(pickGame, 'alice', GAME.shared.id);
  const host = await s.read(actorUi, 'alice');
  const watcher = await s.read(actorUi, 'bob');
  for (const screen of ['puzzle-sprint', 'puzzle-survival']) {
    await s.apply(openGameChoice, 'alice', screen);
    await host.get('puzzle-challenge-rules').expect.visible();
    await host.get(Handles.puzzleFeedSetup).expect.hidden();
    await s.read(bringToFront, 'bob');
    await watcher.get('puzzle-challenge-waiting-for-host').expect.visible();
    await watcher.get('puzzle-challenge-rules').expect.hidden();
    await s.apply(goBackInGame, 'alice');
    await host.get(Handles.gameChoice('puzzle')).expect.visible();
    await host.get(Handles.gameChoice(screen)).expect.visible();
  }
}, 120_000);

test('visiting a challenge leaves an unfinished feed attempt intact', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openPuzzleFeed, 'alice', GAME.shared.id);
  const puzzle = present(await s.read(readPuzzleOnBoard, 'alice'), 'puzzle');
  await s.apply(leavePuzzleForGameChoices, 'alice');
  await s.apply(openGameChoice, 'alice', 'puzzle-sprint');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('puzzle-challenge-rules').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(goBackToPuzzleFeed, 'alice');
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBe(puzzle);
  expect(await s.read(puzzleStarts, 'alice')).toEqual([puzzle]);
}, 120_000);

test('a puzzle with no opponent is checked with every line move belonging to its solver', () => {
  expect(() => assertHarnessGame(SOLO_COUNT_GAME)).not.toThrow();
});

test('a one-person puzzle keeps every applicable law', () => {
  expect([...refusals(SOLO_COUNT_GAME).keys()]).toEqual([]);
});

import { expect, test } from 'bun:test';
import { matchStep } from '@platform/gherkin-shared/registry';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  closePuzzleFeedSettingsNoWait,
  includePlayedPuzzles,
  openPuzzleFeedSettings,
  readFeedHistoryLabel,
  setPuzzleFeedTheme,
} from '@product/game-session-harness/puzzle-feed';
import { isPuzzleSetupShown } from '@product/game-session-harness/puzzle-places';
import { writeKnownPuzzlePool } from '@product/game-session-harness/puzzle-pool';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import { openGamePuzzles } from '@product/game-session-harness/puzzle-screen';
import { isEmptyFeedShown } from '@product/game-session-harness/puzzle-screen-observations';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { openConformanceHarness } from '../conformance-world';
import '../steps/puzzle-feed.steps';
import { SOLO_COUNT_GAME } from './solo-count-game';

// regression: themed-pool-already-current-puzzle
test('the shared themed-pool precondition completes an already served solo puzzle', async () => {
  await using s = await openConformanceHarness();
  const id = SOLO_COUNT_GAME.shared.id;
  const puzzle = 'solo-count/two-twos';
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(writeKnownPuzzlePool, id, [{ id: puzzle }]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBe(puzzle);
  const world: HarnessWorld = {
    s,
    memo: new Map(),
    ctx: {
      packageName: '@product/game-plugins-harness',
      featureUri: 'product/play/specs/puzzle-exhaust.feature',
      featureName: 'A themed feed',
      scenarioName: 'The matching puzzle is already served',
      scenarioLine: 1,
      tags: [],
      testId: 'solo-themed-current',
      variant: { id, label: SOLO_COUNT_GAME.label },
    },
  };
  const step = matchStep(
    "Alice has already played the pool's one puzzle with a theme of the game's known puzzle"
  );
  if (step.kind !== 'match') throw new Error(`Expected one step: ${step.kind}`);
  await step.definition.body(world, ...step.args);
  await s.apply(openPuzzleFeedSettings, 'alice');
  await s.apply(setPuzzleFeedTheme, 'alice', id, 'short');
  await s.apply(closePuzzleFeedSettingsNoWait, 'alice');
  await s.until((surf) => isEmptyFeedShown(surf, 'alice'), { maxMs: 20_000 });
  await s.apply(includePlayedPuzzles, 'alice');
  expect(await s.read(readPuzzleOnBoard, 'alice')).not.toBeNull();
  await s.apply(openPuzzleFeedSettings, 'alice');
  expect(await s.read(readFeedHistoryLabel, 'alice')).toBe('Any');
}, 120_000);

test('Solve puzzles opens setup and Back returns from play to setup without confirmation', async () => {
  await using s = await openConformanceHarness();
  const id = SOLO_COUNT_GAME.shared.id;
  const puzzle = 'solo-count/two-twos';
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(writeKnownPuzzlePool, id, [{ id: puzzle }]);
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', id);
  await s.apply(openGameChoice, 'alice', 'puzzle');
  expect(await s.read(isPuzzleSetupShown, 'alice')).toBe(true);
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBeNull();
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get(Handles.chessPuzzleStart).tap();
  await s.until(
    async (world) => (await readPuzzleOnBoard(world, 'alice')) === puzzle,
    { maxMs: 10_000 }
  );
  await s.apply(goBackInGame, 'alice');
  await ui.get('game-back-confirm').expect.hidden();
  await ui.get(Handles.chessPuzzleSetup).expect.visible();
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBeNull();
  await ui.get(Handles.chessPuzzleStart).tap();
  await s.until(
    async (world) => (await readPuzzleOnBoard(world, 'alice')) === puzzle,
    { maxMs: 10_000 }
  );
  await s.apply(goBackInGame, 'alice');
  await ui.get('game-back-confirm').expect.hidden();
  await ui.get(Handles.chessPuzzleSetup).expect.visible();
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBeNull();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  expect(await s.read(isPuzzleSetupShown, 'alice')).toBe(false);
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBeNull();
});

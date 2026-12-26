import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { openPuzzlePacksLibrary } from '@product/app-shell-harness/puzzle-packs-library-navigation';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { startJourneyAttempt } from '@product/game-puzzle-harness/content-journey-playing';
import { starterEditions } from '@product/game-puzzle-shared/bundled-content';
import {
  observeSokobanJourneyCounts,
  pushSokobanJourneyRight,
  SOKOBAN_JOURNEY_BOARD,
} from '@product/sokoban-harness/sokoban-journey-board';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-app-harness';

const packId = 'bundled:sokoban:sokoban-starter';
const starter = `content-bundled-${packId}`;
const game = requirePresent(
  GAME_DEFINITIONS.find((entry) => entry.id === 'sokoban')?.puzzlePacks,
  'Sokoban puzzle content'
);
const { documents } = starterEditions('sokoban', game);
function puzzleTile(number: number) {
  const puzzle = documents.find((doc) => doc.id === `${packId}-${number}`);
  return `content-pack-puzzle-${requirePresent(puzzle?.published_revision_id, 'published starter puzzle')}`;
}
const timeoutMs = JOURNEY_WAIT_MS;

async function continueSecond(ui: Driver, id: string, solved: number) {
  await openPuzzlePacksLibrary(ui, 'sokoban', 'play');
  const card = ui.get('content-pack-continue-card');
  await card.expect.text('In progress · Around the corner', { exact: false });
  await card.expect.text(`${solved} of 4 solved`, { exact: false });
  const action = card.get('content-pack-continue');
  await action.expect.text('Continue');
  await action.tap();
  expect(await startJourneyAttempt({ ui, timeoutMs })).toBe(id);
  await observeSokobanJourneyCounts({ ui, timeoutMs }, 1, 0);
}

test('Continue restores the second Warehouse basics puzzle after restart and after a newer solve', async () => {
  await using s = await openHarness();
  const actor = 'alice';
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  const ui = await s.read(actorUi, actor);
  await openPuzzlePacksLibrary(ui, 'sokoban', 'play');
  await ui.get(starter).tap();
  await ui.get('content-pack-puzzles').expect.visible();
  await ui.get(puzzleTile(2)).tap();
  const id = await startJourneyAttempt({ ui, timeoutMs });
  await pushSokobanJourneyRight({ ui, timeoutMs });

  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  const reopened = await s.read(actorUi, actor);
  await continueSecond(reopened, id, 0);

  await openPuzzlePacksLibrary(reopened, 'sokoban', 'play');
  await reopened.get(starter).tap();
  await reopened.get(puzzleTile(1)).tap();
  await SOKOBAN_JOURNEY_BOARD.solve({ ui: reopened, timeoutMs });
  await reopened.get('puzzle-solved').expect.visible();
  await continueSecond(reopened, id, 1);
}, 120_000);

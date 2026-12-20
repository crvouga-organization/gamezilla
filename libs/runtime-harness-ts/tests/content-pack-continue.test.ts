import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { startJourneyAttempt } from '@libs/game-puzzle-harness-ts/content-journey-playing';
import { starterEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { restartApp } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { openContentLibrary } from '@libs/runtime-harness-ts/content-library-navigation';
import { JOURNEY_WAIT_MS } from '@libs/runtime-harness-ts/journey-gestures';
import { requirePresent } from '@libs/runtime-harness-ts/present-value';
import {
  observeSokobanJourneyCounts,
  pushSokobanJourneyRight,
  SOKOBAN_JOURNEY_BOARD,
} from '@libs/sokoban-harness-ts/sokoban-journey-board';
import {
  returnToOwnSpace,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { openHarness } from './open-app-harness';

const packId = 'bundled:sokoban:sokoban-starter';
const starter = `content-bundled-${packId}`;
const game = requirePresent(
  GAME_DEFINITIONS.find((entry) => entry.id === 'sokoban')?.puzzleContent,
  'Sokoban puzzle content'
);
const { documents } = starterEditions('sokoban', game);
function puzzleTile(number: number) {
  const puzzle = documents.find((doc) => doc.id === `${packId}-${number}`);
  return `content-pack-puzzle-${requirePresent(puzzle?.published_revision_id, 'published starter puzzle')}`;
}
const timeoutMs = JOURNEY_WAIT_MS;

async function continueSecond(ui: Driver, id: string, solved: number) {
  await openContentLibrary(ui, 'sokoban', 'play');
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
  await openContentLibrary(ui, 'sokoban', 'play');
  await ui.get(starter).tap();
  await ui.get('content-pack-puzzles').expect.visible();
  await ui.get(puzzleTile(2)).tap();
  const id = await startJourneyAttempt({ ui, timeoutMs });
  await pushSokobanJourneyRight({ ui, timeoutMs });

  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  const reopened = await s.read(actorUi, actor);
  await continueSecond(reopened, id, 0);

  await openContentLibrary(reopened, 'sokoban', 'play');
  await reopened.get(starter).tap();
  await reopened.get(puzzleTile(1)).tap();
  await SOKOBAN_JOURNEY_BOARD.solve({ ui: reopened, timeoutMs });
  await reopened.get('puzzle-solved').expect.visible();
  await continueSecond(reopened, id, 1);
}, 120_000);

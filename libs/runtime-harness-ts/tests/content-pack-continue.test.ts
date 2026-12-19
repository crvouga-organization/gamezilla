import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { startJourneyAttempt } from '@libs/game-puzzle-harness-ts/content-journey-playing';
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

const starter = 'content-bundled-bundled:sokoban:sokoban-starter';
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
  const tiles = (await ui.snapshotHtml())?.match(
    /content-pack-puzzle-bundled:sokoban:sokoban-starter-\d+:[a-f0-9]+/g
  );
  await ui.get(requirePresent(tiles?.[1], 'second puzzle')).tap();
  const id = await startJourneyAttempt({ ui, timeoutMs });
  await pushSokobanJourneyRight({ ui, timeoutMs });

  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  const reopened = await s.read(actorUi, actor);
  await continueSecond(reopened, id, 0);

  await openContentLibrary(reopened, 'sokoban', 'play');
  await reopened.get(starter).tap();
  await reopened.get(requirePresent(tiles?.[0], 'first puzzle')).tap();
  await SOKOBAN_JOURNEY_BOARD.solve({ ui: reopened, timeoutMs });
  await reopened.get('puzzle-solved').expect.visible();
  await continueSecond(reopened, id, 1);
}, 120_000);

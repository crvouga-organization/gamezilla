import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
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
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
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

test('a guest joining a host space mid-Sokoban puzzle spectates live and never sees personal packs', async () => {
  await using s = await openHarness();
  const host = 'alice';
  const guest = 'bob';
  await s.apply(signInWithGoogle, host);
  await s.apply(startSpace, host);
  const hostUi = await s.read(actorUi, host);
  const spaceLink = requirePresent(
    await s.read(readSpaceLink, host),
    'host space link'
  );

  await openPuzzlePacksLibrary(hostUi, 'sokoban', 'play');
  await hostUi.get(starter).tap({ timeoutMs });
  await hostUi.get('content-pack-puzzles').expect.visible({ timeoutMs });
  await hostUi.get(puzzleTile(1)).tap({ timeoutMs });
  await startJourneyAttempt({ ui: hostUi, timeoutMs });
  await pushSokobanJourneyRight({ ui: hostUi, timeoutMs });
  await observeSokobanJourneyCounts({ ui: hostUi, timeoutMs }, 1, 0);

  await s.apply(signInWithGoogle, guest);
  await s.apply(joinViaLink, guest, spaceLink);
  const guestUi = await s.read(actorUi, guest);

  await guestUi.get('spectator-indicator').expect.visible({ timeoutMs });
  await guestUi.get('content-attempt-watching').expect.visible({ timeoutMs });
  await guestUi
    .get('puzzle-attempt-position')
    .expect.text('1 of 4', { timeoutMs });
  await observeSokobanJourneyCounts({ ui: guestUi, timeoutMs }, 1, 0);
  await guestUi.get('content-pack-continue').expect.hidden({ timeoutMs });
  await guestUi.get('content-starter-packs').expect.hidden({ timeoutMs });
  await guestUi.get('content-undo').expect.hidden({ timeoutMs });
  await guestUi.get('content-open-progress').expect.hidden({ timeoutMs });

  await SOKOBAN_JOURNEY_BOARD.solve({ ui: hostUi, timeoutMs });
  await hostUi.get('puzzle-solved').expect.visible({ timeoutMs });
  await guestUi.get('puzzle-solved').expect.visible({ timeoutMs });
  expect(await guestUi.get('content-open-progress').isVisible()).toBe(false);

  await hostUi.get('content-board-next-puzzle').tap({ timeoutMs });
  await hostUi
    .get('puzzle-attempt-position')
    .expect.text('2 of 4', { timeoutMs });
  await guestUi
    .get('puzzle-attempt-position')
    .expect.text('2 of 4', { timeoutMs });
  await guestUi.get('spectator-indicator').expect.visible({ timeoutMs });

  await hostUi.get(Handles.navBack).tap({ timeoutMs });
  await hostUi.get('game-back-confirm').expect.hidden({ timeoutMs });
  await hostUi.get('content-pack-puzzles').expect.visible({ timeoutMs });
  await guestUi
    .get('content-puzzle-waiting-for-host')
    .expect.visible({ timeoutMs });
  await guestUi.get('content-starter-packs').expect.hidden({ timeoutMs });
}, 120_000);

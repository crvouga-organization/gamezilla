import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { startJourneyAttempt } from '@libs/game-puzzle-harness-ts/content-journey-playing';
import { starterEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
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
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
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

  await openContentLibrary(hostUi, 'sokoban', 'play');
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

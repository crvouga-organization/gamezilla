import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { openPuzzlePacksLibrary } from '@product/app-shell-harness/puzzle-packs-library-navigation';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import { openContentPlace } from '@product/game-puzzle-harness/content-journey-device';
import { startJourneyAttempt } from '@product/game-puzzle-harness/content-journey-playing';
import {
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

const actor = 'alice';
const timeoutMs = JOURNEY_WAIT_MS;

async function bookmarkFirstPuzzle(ui: Driver, gameId: string) {
  const game = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
  const pack = requirePresent(
    game?.puzzlePacks?.starterPacks?.[0],
    'starter pack'
  );
  const puzzle = requirePresent(pack.puzzles[0], 'first puzzle');
  await openPuzzlePacksLibrary(ui, gameId, 'play');
  await ui.get('content-bundled-bundled:' + gameId + ':' + pack.id).tap();
  await ui.get('content-pack-next').tap();
  const id = await startJourneyAttempt({ ui, timeoutMs });
  const board = ui.get('content-attempt');
  const source = requirePresent(
    await board.attribute('data-sourceid'),
    'puzzle revision'
  );
  expect(source.startsWith(`bundled:${gameId}:${puzzle.id}:`)).toBe(true);
  await openContentPlace({ ui, timeoutMs }, 'progress');
  const toggle = ui.get('content-attempt-bookmark');
  await toggle.expect.text('Bookmark');
  await toggle.wait('enabled', { timeoutMs });
  await toggle.tap();
  await toggle.expect.text('Remove bookmark');
  return { id, source, title: puzzle.title };
}

async function restart(s: OpenHarness) {
  await s.apply(restartApp, actor);
  await s.apply(returnToOwnSpace, actor);
  return s.read(actorUi, actor);
}

async function filterBookmarks(ui: Driver) {
  const filter = ui.get('content-history-bookmarks');
  await filter.expect.text('Bookmarked');
  await filter.wait('enabled', { timeoutMs });
  await filter.tap();
  await filter.expect.text('Show all puzzles');
  return filter;
}

for (const { gameId } of GAME_PUZZLE_PACKS) {
  test(`${gameId} puzzle history reopens a bookmarked pack attempt at its original revision`, async () => {
    await using s = await openHarness();
    await s.apply(signInWithGoogle, actor);
    await s.apply(startSpace, actor);
    const ui = await s.read(actorUi, actor);
    const saved = await bookmarkFirstPuzzle(ui, gameId);
    const reopened = gameId === 'numberlink' ? await restart(s) : ui;
    await openPuzzlePacksLibrary(reopened, gameId, 'history');
    await filterBookmarks(reopened);
    const row = reopened.get('content-attempt-' + saved.id);
    await row.expect.text(saved.title, { exact: false });
    await row.tap();
    const board = reopened.get('content-attempt');
    await board.expect.visible();
    expect(await board.attribute('data-attemptid')).toBe(saved.id);
    expect(await board.attribute('data-sourceid')).toBe(saved.source);
    await openContentPlace({ ui: reopened, timeoutMs }, 'progress');
    const toggle = reopened.get('content-attempt-bookmark');
    await toggle.expect.text('Remove bookmark');
    if (gameId !== 'numberlink') return;

    await toggle.tap();
    await toggle.expect.text('Bookmark');
    const restored = await restart(s);
    await openPuzzlePacksLibrary(restored, gameId, 'history');
    const original = restored.get('content-attempt-' + saved.id);
    await original.expect.text(saved.title, { exact: false });
    const filter = await filterBookmarks(restored);
    await original.expect.hidden();
    await restored
      .get('content-library-history')
      .expect.text('No matching puzzles', { exact: false });
    await filter.tap();
    await filter.expect.text('Bookmarked');
    await original.expect.text(saved.title, { exact: false });
  }, 120_000);
}

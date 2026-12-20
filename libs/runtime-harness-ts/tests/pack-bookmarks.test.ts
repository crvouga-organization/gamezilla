import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { openContentPlace } from '@libs/game-puzzle-harness-ts/content-journey-device';
import { startJourneyAttempt } from '@libs/game-puzzle-harness-ts/content-journey-playing';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import { restartApp } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { openContentLibrary } from '@libs/runtime-harness-ts/content-library-navigation';
import { JOURNEY_WAIT_MS } from '@libs/runtime-harness-ts/journey-gestures';
import { requirePresent } from '@libs/runtime-harness-ts/present-value';
import {
  returnToOwnSpace,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { openHarness } from './open-app-harness';

const actor = 'alice';
const timeoutMs = JOURNEY_WAIT_MS;

async function bookmarkFirstPuzzle(ui: Driver, gameId: string) {
  const game = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
  const pack = requirePresent(
    game?.puzzleContent?.starterPacks?.[0],
    'starter pack'
  );
  const puzzle = requirePresent(pack.puzzles[0], 'first puzzle');
  await openContentLibrary(ui, gameId, 'play');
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
    await openContentLibrary(reopened, gameId, 'history');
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
    await openContentLibrary(restored, gameId, 'history');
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

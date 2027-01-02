import { expect, test } from 'bun:test';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import { joinPuzzleTeam } from '@product/game-session-harness/catalogue-load';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import {
  followPuzzleImport,
  readPuzzleImport,
  startPuzzleLoading,
} from '@product/game-session-harness/puzzle-import-ui';
import {
  openLoaderPlace,
  readLoaderPosition,
} from '@product/game-session-harness/puzzle-loader-places';
import {
  leavePuzzleForGameChoices,
  openPuzzleFeed,
} from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from './open-chess-harness';

async function sees(world: ProductHarness, id: string): Promise<boolean> {
  return (await actorUi(world, 'alice')).get(id).isVisible();
}

// regression: puzzle-import-derived-snapshot-loop
// regression: puzzle-import-blocks-request
test('admin puzzle loader accepts a two-part CSV and leaves its worker available to stop', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(joinPuzzleTeam, 'alice');
  await s.apply(followPuzzleImport, 'alice');
  expect(
    await s.until((world) => readPuzzleImport(world, 'alice'), {
      pred: (view) => !view.denied,
      maxMs: 15000,
    })
  ).toMatchObject({ status: 'ready', denied: false });
  expect(await s.read(readLoaderPosition, 'alice')).toMatchObject({
    place: 'load',
  });
  await s.apply(openLoaderPlace, 'alice', 'source');
  expect(await s.read(readLoaderPosition, 'alice')).toMatchObject({
    place: 'source',
  });
  expect(await s.read(sees, 'puzzle-load-start')).toBe(false);
  await s.apply(openLoaderPlace, 'alice', 'load');
  expect(await s.read(readLoaderPosition, 'alice')).toMatchObject({
    place: 'load',
  });
  await s.apply(startPuzzleLoading, 'alice');
  expect(await s.read(readPuzzleImport, 'alice')).toMatchObject({
    status: 'adding',
    stopOffered: true,
    startOffered: false,
    added: 0,
  });
}, 30000);

test('chess offers its settings to an admin without administrative tools', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(joinPuzzleTeam, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openPuzzleFeed, 'alice', CHESS_GAME_ID);
  await s.apply(leavePuzzleForGameChoices, 'alice');
  expect(await s.read(sees, Handles.spaceModes)).toBe(true);
  expect(await s.read(sees, Handles.spaceMode('settings'))).toBe(true);
  await s.apply(openSpaceMode, 'alice', 'settings', CHESS_GAME_ID);
  expect(await s.read(sees, 'game-settings')).toBe(true);
  expect(await s.read(sees, 'chess-settings-developer')).toBe(false);
}, 30000);

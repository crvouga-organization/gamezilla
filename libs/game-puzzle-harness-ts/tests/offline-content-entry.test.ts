import { expect, test } from 'bun:test';
import { contentDraftTitle } from '@libs/game-puzzle-harness-ts/content-observations';
import { createContentThroughScreen } from '@libs/game-puzzle-harness-ts/content-screen-actions';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import { contentDeviceOffline } from '@libs/game-puzzle-harness-ts/offline-actions';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

test('an empty offline content library still opens its private builder', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('1bf9f041655beb8f'));
  await run.apply(contentDeviceOffline, 'alice:phone');
  await run.apply(createContentThroughScreen, 'alice:phone', 'River');
  expect(await run.read(contentDraftTitle, 'alice:phone')).toBe('River');
});

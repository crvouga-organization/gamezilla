import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { contentDraftTitle } from '@product/game-puzzle-harness/content-observations';
import { createContentThroughScreen } from '@product/game-puzzle-harness/content-screen-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { contentDeviceOffline } from '@product/game-puzzle-harness/offline-actions';

test('an empty offline content library still opens its private builder', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('1bf9f041655beb8f'));
  await run.apply(contentDeviceOffline, 'alice:phone');
  await run.apply(createContentThroughScreen, 'alice:phone', 'River');
  expect(await run.read(contentDraftTitle, 'alice:phone')).toBe('River');
});

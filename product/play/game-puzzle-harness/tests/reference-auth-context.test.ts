import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { chooseContentGame } from '@product/game-puzzle-harness/content-actions';
import { currentSavedContentDraft } from '@product/game-puzzle-harness/content-observations';
import { createContentThroughScreen } from '@product/game-puzzle-harness/content-screen-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';

// regression: puzzle-reference-missing-auth-context
test('a cold authoring screen can render its permission states while the saved draft arrives', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('673b567911102359'));
  await run.apply(chooseContentGame, 'alice:phone');
  await run.apply(createContentThroughScreen, 'alice:phone', 'River');
  expect(await run.read(currentSavedContentDraft, 'alice:phone')).toMatchObject(
    { title: 'River' }
  );
});

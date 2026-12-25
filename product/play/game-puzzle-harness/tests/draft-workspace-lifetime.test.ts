import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  arrangeContentDraft,
  changeContentMetadata,
} from '@product/game-puzzle-harness/content-actions';
import { currentSavedContentDraft } from '@product/game-puzzle-harness/content-observations';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { saveMetadataThroughScreen } from '@product/game-puzzle-harness/metadata-screen-actions';

test('independent head and draft watch deliveries keep the pending editor alive', async () => {
  // regression: puzzle-autosave-remount-loses-next-field
  await using run = await CONTENT_TARGET.open(exampleSetup('f1dd5ec2c3fbf35d'));
  await run.apply(arrangeContentDraft, 'alice:phone', {
    title: 'River',
    valid: false,
  });
  await run.apply(changeContentMetadata, 'alice:phone', {
    description: 'Connect the riverbanks',
    difficulty: 'Hard',
  });
  await run.apply(saveMetadataThroughScreen, 'alice:phone');
  expect(await run.read(currentSavedContentDraft, 'alice:phone')).toMatchObject(
    { description: 'Connect the riverbanks', difficulty: 'Hard' }
  );
});

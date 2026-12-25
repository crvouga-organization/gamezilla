import { expect } from 'bun:test';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { finishSavingChosenPuzzleFile } from './puzzle-file-actions';
import { inspectPuzzleImport } from './puzzle-import-ui';

When('{actor} saves the chosen file', async (w, actor: Actor) => {
  await w.s.apply(finishSavingChosenPuzzleFile, actor);
});
Then('this environment is not adding puzzles', async (w) => {
  expect((await inspectPuzzleImport(w.s)).status).not.toBe('adding');
});

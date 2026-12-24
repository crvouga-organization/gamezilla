import {
  advanceCatalogueLoad,
  failCatalogueLoad,
  finishCatalogueLoad,
} from '@product/game-session-harness/catalogue-load';
import {
  controlPuzzleFileSave,
  finishSavingChosenPuzzleFile,
  leavePuzzleLoading,
} from '@product/game-session-harness/puzzle-file-actions';
import {
  prepareChosenPuzzleFile,
  prepareSavingPuzzleFile,
} from '@product/game-session-harness/puzzle-file-setup';
import { preparePuzzleImport } from '@product/game-session-harness/puzzle-import-setup';
import { Given } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

Given('adding puzzles finished after {actor} left', async (w, actor: Actor) => {
  await w.s.apply(preparePuzzleImport);
  await w.s.apply(leavePuzzleLoading, actor);
  await w.s.apply(finishCatalogueLoad);
});
Given('adding puzzles failed after {actor} left', async (w, actor: Actor) => {
  await w.s.apply(preparePuzzleImport);
  await w.s.apply(advanceCatalogueLoad);
  await w.s.apply(leavePuzzleLoading, actor);
  await w.s.apply(failCatalogueLoad);
});
Given(
  '{actor} left before the first puzzle file finished saving',
  async (w, actor: Actor) => {
    await w.s.apply(prepareSavingPuzzleFile, actor);
    await w.s.apply(leavePuzzleLoading, actor);
    await w.s.apply(controlPuzzleFileSave, null, actor);
  }
);
Given(
  '{actor} has left after the puzzle file finished saving',
  async (w, actor: Actor) => {
    await w.s.apply(prepareChosenPuzzleFile, false, actor);
    await w.s.apply(finishSavingChosenPuzzleFile, actor);
    await w.s.apply(leavePuzzleLoading, actor);
  }
);

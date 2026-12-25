import { expect } from 'bun:test';
import { savePuzzleFileInAnotherEnvironment } from '@product/game-session-harness/puzzle-import-environments';
import { openLoaderPlace } from '@product/game-session-harness/puzzle-loader-places';
import {
  inspectPuzzleSource,
  noSavedPuzzleFile,
  readPuzzleSource,
  savePuzzleFile,
  seedSavedPuzzleFile,
} from '@product/game-session-harness/puzzle-source-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

Given('no puzzle file has been saved', (w) => w.s.apply(noSavedPuzzleFile));
Given('the team has saved a puzzle file', (w) =>
  w.s.apply(seedSavedPuzzleFile)
);
Given('the team has saved a puzzle file in another environment', (w) =>
  w.s.apply(savePuzzleFileInAnotherEnvironment)
);
When('{actor} saves a puzzle file', async (w, actor: Actor) => {
  await w.s.apply(savePuzzleFile, actor);
});
Then(
  '{actor} is not asked to provide a puzzle file',
  async (w, actor: Actor) => {
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      needsFile: false,
    });
  }
);
Then(
  '{actor} is asked to provide a puzzle file before adding puzzles',
  async (w, actor: Actor) => {
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      saved: false,
      needsFile: true,
      chooseEnabled: true,
      saveOffered: true,
      startOffered: false,
    });
  }
);
Then(
  '{actor} is offered to add puzzles from the saved puzzle file',
  async (w, actor: Actor) => {
    await w.s.apply(openLoaderPlace, actor, 'load');
    await w.s.until((s) => readPuzzleSource(s, actor), {
      pred: (source) => source.startOffered,
      maxMs: 15000,
    });
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      saved: true,
      startOffered: true,
    });
  }
);
Then(
  '{actor} is not offered to save another puzzle file',
  async (w, actor: Actor) => {
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      saved: true,
      saveOffered: false,
    });
  }
);
Then(
  '{actor} is told a connection is needed to save a puzzle file',
  async (w, actor: Actor) => {
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      saved: false,
      offline: true,
    });
  }
);

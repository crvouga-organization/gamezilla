import { expect } from 'bun:test';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import { joinPuzzleTeam } from '@product/game-session-harness/catalogue-load';
import { prepareChosenPuzzleFile } from '@product/game-session-harness/puzzle-file-setup';
import {
  followPuzzleImport,
  untilPuzzleImport,
} from '@product/game-session-harness/puzzle-import-ui';
import { openLoaderPlace } from '@product/game-session-harness/puzzle-loader-places';
import {
  inspectPuzzleSource,
  readPuzzleSource,
} from '@product/game-session-harness/puzzle-source-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

Given(
  '{actor} is on the team for this environment',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(joinPuzzleTeam, actor);
    await w.s.apply(followPuzzleImport, actor, CHESS_GAME_ID);
    await untilPuzzleImport(w.s, actor, {
      pred: (view) => !view.denied,
      maxMs: 15000,
    });
  }
);
Given('{actor} has chosen the first Lichess file', (w, actor: Actor) =>
  w.s.apply(prepareChosenPuzzleFile, false, actor)
);
Given(
  '{actor} has chosen a file that is not a Lichess file',
  (w, actor: Actor) => w.s.apply(prepareChosenPuzzleFile, true, actor)
);
Then(
  '{actor} is offered to add puzzles from the saved Lichess file',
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
  '{actor} is told the file could not be saved and why',
  async (w, actor: Actor) => {
    expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
      saveFailed: true,
      saveError: expect.stringContaining('Lichess'),
    });
  }
);
Then('{actor} is offered to choose a Lichess file', async (w, actor: Actor) => {
  expect(await inspectPuzzleSource(w.s, actor)).toMatchObject({
    chooseEnabled: true,
  });
});

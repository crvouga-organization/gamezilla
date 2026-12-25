import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { starterEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  goBackInGame,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { openContentLibrary } from '@libs/runtime-harness-ts/content-library-navigation';
import { requirePresent } from '@libs/runtime-harness-ts/present-value';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openHarness } from './open-app-harness';

const actor = 'alice';

async function leaveBoard(s: OpenHarness) {
  const ui = await s.read(actorUi, actor);
  await s.apply(goBackInGame, actor);
  await ui.get('game-back-confirm').expect.hidden();
  await ui.get('content-attempt').expect.hidden();
}

async function leaveTwoUnfinished(s: OpenHarness, gameId: string) {
  const ui = await s.read(actorUi, actor);
  const board = ui.get('content-attempt');
  await openContentLibrary(ui, gameId, 'play');
  const game = requirePresent(
    GAME_DEFINITIONS.find((entry) => entry.id === gameId)?.puzzleContent,
    'puzzle content'
  );
  const pack = requirePresent(game.starterPacks?.[0], 'starter pack');
  const puzzle = requirePresent(pack.puzzles.at(-1), 'last puzzle');
  await ui.get('content-bundled-bundled:' + gameId + ':' + pack.id).tap();
  await ui.get('content-pack-next').tap();
  await board.expect.visible();
  const first = requirePresent(
    await board.attribute('data-attemptid'),
    'first attempt'
  );
  await leaveBoard(s);
  await ui.get('content-pack-puzzles').expect.visible();
  const { documents } = starterEditions(gameId, game);
  const last = documents.find(
    (doc) => doc.id === `bundled:${gameId}:${puzzle.id}`
  );
  const revision = requirePresent(
    last?.published_revision_id,
    'last puzzle revision'
  );
  await ui.get(`content-pack-puzzle-${revision}`).tap();
  await board.expect.visible();
  const saved = requirePresent(
    await board.attribute('data-attemptid'),
    'saved attempt'
  );
  expect(saved).not.toBe(first);
  await leaveBoard(s);
  await ui.get('content-pack-puzzles').expect.visible();
  await s.apply(goBackInGame, actor);

  return { puzzle, pack, saved };
}

for (const { gameId } of GAME_PUZZLE_PACKS) {
  test(`${gameId} Continue resumes the newest of two unfinished puzzles before any solve, including after reopening Play`, async () => {
    await using s = await openHarness();
    await s.apply(signInWithGoogle, actor);
    await s.apply(startSpace, actor);
    await s.apply(pickGame, actor, gameId);
    const ui = await s.read(actorUi, actor);
    const board = ui.get('content-attempt');
    const play = ui.get(Handles.gameChoice('puzzle-library'));
    const { puzzle, pack, saved } = await leaveTwoUnfinished(s, gameId);
    const card = ui.get('content-pack-continue-card');
    await card.expect.text(puzzle.title, { exact: false });
    await card.expect.text('0 of ' + pack.puzzles.length + ' solved', {
      exact: false,
    });
    const resume = card.get('content-pack-continue');
    await resume.expect.text('Continue');
    await resume.tap();
    await board.expect.visible();
    expect(await board.attribute('data-attemptid')).toBe(saved);
    await leaveBoard(s);
    await ui.get('content-play-packs').expect.visible();
    await s.apply(goBackInGame, actor);
    await play.tap();
    await ui.get('content-play-packs').expect.visible();
    await resume.tap();
    await board.expect.visible();
    expect(await board.attribute('data-attemptid')).toBe(saved);
  }, 120_000);
}

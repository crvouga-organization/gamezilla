import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { seedBuiltInPacks } from '@product/app-shell-server/seed-built-in-packs';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import {
  goBackInGame,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from './open-app-harness';

const reachDailyPuzzles = defineAction({
  name: 'reachDailyPuzzles',
  act: (s: ProductHarness) => {
    s.session.scheduler.clock.set(Date.UTC(2026, 11, 22, 12));
  },
});

const deployPuzzlePacks = defineAction({
  name: 'deployPuzzlePacks',
  act: (s: ProductHarness) =>
    seedBuiltInPacks({
      sqlClient: s.harness.serverSql.sqlClient,
      logger: createNoopLogger(),
      clock: s.harness.clock,
    }),
});

async function solveSokoban(
  ui: Awaited<ReturnType<typeof actorUi>>,
  witness: readonly string[]
) {
  const arrows = new Map<
    string,
    'arrowRight' | 'arrowLeft' | 'arrowDown' | 'arrowUp'
  >([
    ['r', 'arrowRight'],
    ['l', 'arrowLeft'],
    ['d', 'arrowDown'],
    ['u', 'arrowUp'],
  ] as const);
  for (const move of witness) {
    const key = arrows.get(move);
    if (!key) throw new Error('Unknown Sokoban move');
    await ui.get('sokoban-board').key(key);
    await ui
      .get('content-position-save-status')
      .expect.text('Progress saved on this device.', { exact: false });
  }
}

for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
  test(`${gameId} opens the daily puzzle in its published pack and continues the same attempt`, async () => {
    await using s = await openHarness();
    const actor = 'alice';
    await s.apply(reachDailyPuzzles);
    await s.apply(deployPuzzlePacks);
    await s.apply(signInWithGoogle, actor);
    await s.apply(startSpace, actor);
    await s.apply(pickGame, actor, gameId);
    const ui = await s.read(actorUi, actor);
    await ui.get(Handles.gameChoice('puzzle-library')).tap();
    await ui.get('content-library-browse').expect.visible();
    await ui.get('puzzle-pack-daily').expect.hidden();
    await s.apply(goBackInGame, actor);
    await ui.get(Handles.gameChoice('puzzle-daily')).tap();
    const daily = ui.get('puzzle-pack-daily-play');
    await daily.expect.text('Play daily puzzle');
    await ui.get('content-library-browse').expect.hidden();
    await daily.wait('enabled');
    const card = await ui.get('puzzle-pack-daily').text();
    await daily.tap();
    const board = ui.get('content-attempt');
    await board.expect.visible();
    const id = await board.attribute('data-attemptid');
    expect(id).toBeTruthy();
    const packId = await board.attribute('data-packrevisionid');
    const sourceId = await board.attribute('data-sourceid');
    const pack = packs.find((entry) =>
      packId?.startsWith(`bundled:${gameId}:${entry.id}:`)
    );
    const puzzle = pack?.puzzles.find((entry) =>
      sourceId?.startsWith(`bundled:${gameId}:${entry.id}:`)
    );
    if (!pack || !puzzle)
      throw new Error(`Unknown Daily Puzzle in pack ${packId} / ${sourceId}`);
    expect(card).toContain(pack.title);
    expect(card).toContain(puzzle.title);
    await s.apply(goBackInGame, actor);
    await ui.get('game-back-confirm').expect.hidden();
    await daily.expect.text('Continue daily puzzle');
    await daily.tap();
    await board.expect.visible();
    expect(await board.attribute('data-attemptid')).toBe(id);
    if (gameId !== 'sokoban') return;
    await solveSokoban(ui, puzzle.witness);
    await ui.get('puzzle-pack-daily-done').expect.visible();
    await ui.get('content-board-next-puzzle').expect.hidden();
    await ui.get('game-result-close').tap();
    await s.apply(goBackInGame, actor);
    await daily.expect.text('Play again');
    expect(await ui.get('puzzle-pack-daily').text()).toContain(
      `1 star · ${String(puzzle.witness.length)} moves`
    );
    await daily.tap();
    await board.expect.visible();
    expect(await board.attribute('data-sourceid')).toBe(sourceId);
    expect(await board.attribute('data-attemptid')).not.toBe(id);
  }, 120_000);
}

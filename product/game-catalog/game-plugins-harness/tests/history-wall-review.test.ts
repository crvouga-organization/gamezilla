import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplay } from './open-replay';

async function resignAfterWalls(s: OpenHarness) {
  const game = turnConformanceGameOf({ id: 'quoridor' }, 'wall review').shared;
  await s.apply(establishGameSession, game.id, { active: false });
  const ui = await s.read(actorUi, 'alice');
  expect((await s.read(gameSessionView, 'alice')).current?.status).toBe(
    'configuring'
  );
  await ui.get('game-session-board-review-walls').expect.hidden();
  await s.apply(configureGameSessionChoice, 'alice', { operation: 'start' });
  const walls = ['d4h', 'e6h'];
  await s.apply(playRemainingGameSessionMoves, 'alice', 'bob', walls);
  const position = game.turnGame.rules.replay(walls, walls.length);
  for (const actor of ['alice', 'bob']) {
    const view = await s.read(gameSessionView, actor);
    expect(view.current).toMatchObject({
      status: 'active',
      turn: 'white',
      fen: position,
    });
    const player = await s.read(actorUi, actor);
    await player.get('game-session-board').expect.visible();
    await player.get('game-session-board-review-walls').expect.hidden();
  }
  await s.apply(configureGameSessionChoice, 'alice', { operation: 'resign' });
  expect((await s.read(gameSessionView, 'alice')).current).toMatchObject({
    status: 'completed',
    outcome: 'black wins by resignation',
    fen: position,
  });
  return position;
}

test('Quoridor shows wall detours at the end of a resigned game in History', async () => {
  await using s = await openConformanceHarness();
  const position = await resignAfterWalls(s);
  const ui = await openReplay(s, 'alice');
  const review = ui.get('game-history-board-review-walls');
  const summary = ui.get('game-history-review-move');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
  await review.expect.visible();
  await ui.get('game-history-review-first').tap();
  await summary.expect.text('No moves yet', { exact: false });
  await review.expect.hidden();
  await ui.get('game-history-review-forward').tap();
  await summary.expect.text('Move 1 of 2', { exact: false });
  await review.expect.hidden();
  await ui.get('game-history-review-last').tap();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
  await review.tap();
  const pawn = ui.get('game-history-board-review-action-e1');
  await pawn.expect.visible();
  expect(await pawn.attribute('aria-label')).toContain(
    'shortest route for South red circle, 9 steps remaining'
  );
  await ui.get('game-history-board-review-close').tap();
  await review.expect.visible();
}, 120_000);

import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { configureGameSessionChoice } from '@libs/game-session-harness-ts/game-session-ui';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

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
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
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

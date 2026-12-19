import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

for (const id of [
  'chess',
  'connect-four',
  'quoridor',
  'quoridor-hill',
] as const) {
  test(id +
    ' explores a position across move orders and reopens the exact ply', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'position search');
    const history = game.fixtures.firstSideVictory;
    await s.apply(establishGameSession, game.shared.id, { history });
    await s.apply(openGameHistory, 'alice');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('history-explore').tap();
    const choose = ui.get('history-continuation');
    await choose.tap();
    const ply = 3;
    for (let i = 0; i < ply; i++) await choose.tap();
    await ui.get('history-explore-position').tap();
    await ui.get('game-history-record').tap();
    await ui.get('game-history-review-move').expect.visible();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
      publicPosition(playedRulesOf(game).replay(history, ply))
    );
    await ui.get('game-session-commands').tap();
    await ui.get('game-history-find-position').tap();
    await choose.expect.visible();
    await ui.get('game-history-record').tap();
    await ui.get('game-history-review-move').expect.visible();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
      publicPosition(playedRulesOf(game).replay(history, ply))
    );
    await ui.get(Handles.navBack).tap();
    await choose.expect.visible();
    await ui.get('history-explore-position').expect.hidden();
  }, 120_000);
}

test('chess finds a later reply to a repeated position and replays that ply', async () => {
  await using s = await openConformanceHarness();
  const game = turnConformanceGameOf({ id: 'chess' }, 'repeated position');
  const history = [
    'e2e4',
    'e7e5',
    'f1c4',
    'g8f6',
    'b1c3',
    'f6g8',
    'c3b1',
    'b8c6',
    'd1h5',
    'g8f6',
    'h5f7',
  ];
  await s.apply(establishGameSession, game.shared.id, { history });
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('history-explore').tap();
  const choose = ui.get('history-continuation');
  await choose.tap();
  for (let i = 0; i < 3; i++) await choose.tap();
  await ui.get('history-explore-position').tap();
  const anyMove = ui.get('history-position-any-move');
  await anyMove.expect.text('Find at any move');
  await choose.expect.text('Nf6', { exact: false });
  await anyMove.tap();
  await anyMove.expect.text('Only move 3');
  await choose.expect.text('Nc6', { exact: false });
  await choose.tap();
  await choose.expect.text('Qh5', { exact: false });
  const record = ui.get('game-history-record');
  await anyMove.tap();
  await record.expect.hidden();
  await anyMove.tap();
  await record.tap();
  await ui.get('game-history-review-move').expect.visible();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
    publicPosition(playedRulesOf(game).replay(history, 8))
  );
}, 120_000);

import { expect, test } from 'bun:test';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@product/game-session-harness/played-rules';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { dismissReviewReport } from './open-replay';
import { present } from './present-value';

async function findOpening(
  ui: Awaited<ReturnType<typeof actorUi>>,
  move: string
) {
  await dismissReviewReport(ui);
  await ui.get('game-history-review-first').tap();
  await ui.get('game-history-review-move').expect.text('No moves yet', {
    exact: false,
  });
  await ui.get('game-session-commands').tap();
  await ui.get('game-history-find-position').tap();
  await ui.get('history-position-any-move').expect.text('Find at any move');
  await ui.get('history-continuation').expect.text(move, { exact: false });
}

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
    await ui.get('history-menu').tap();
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
    await ui.get('game-history-record').tap();
    await findOpening(
      ui,
      present(game.fixtures.firstSideVictoryLabels[0], 'opening move')
    );
    await ui.get('game-history-record').tap();
    await ui.get('game-history-review-move').expect.visible();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
      publicPosition(playedRulesOf(game).replay(history, 0))
    );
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
  await ui.get('history-menu').tap();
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

test('chess finds the later e4 after both knights return to the opening position', async () => {
  await using s = await openConformanceHarness();
  const game = turnConformanceGameOf({ id: 'chess' }, 'repeated opening');
  const history = [
    'g1f3',
    'g8f6',
    'f3g1',
    'f6g8',
    'e2e4',
    'e7e5',
    'f1c4',
    'b8c6',
    'd1h5',
    'g8f6',
    'h5f7',
  ];
  await s.apply(establishGameSession, game.shared.id, { history });
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const record = ui.get('game-history-record');
  await record.tap();
  await findOpening(ui, 'Nf3');
  const anyMove = ui.get('history-position-any-move');
  const choose = ui.get('history-continuation');
  await anyMove.tap();
  await anyMove.expect.text('Starting positions only');
  await choose.expect.text('e4', { exact: false });
  await choose.tap();
  await choose.expect.text('e5', { exact: false });
  await record.tap();
  await ui
    .get('game-history-review-move')
    .expect.text('Move 5 of 11', { exact: false });
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
    publicPosition(playedRulesOf(game).replay(history, 5))
  );
}, 120_000);

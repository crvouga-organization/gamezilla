import { expect, test } from 'bun:test';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@product/game-session-harness/played-rules';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Handles } from '@product/test-ids-shared/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { dismissReviewReport } from './open-replay';

test('Chess history opens the numbered PGN move, including a later occurrence of the same reply', async () => {
  await using s = await openConformanceHarness();
  const game = turnConformanceGameOf({ id: 'chess' }, 'PGN search');
  const mate = game.fixtures.firstSideVictory;
  const history = [
    ...mate.slice(0, 2),
    'g1f3',
    'g8f6',
    'f3g1',
    'f6g8',
    ...mate.slice(2),
  ];
  await s.apply(establishGameSession, game.shared.id, { history });
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const search = ui.get('game-history-search');
  const record = ui.get('game-history-record');
  const tips = ui.get('history-search-tips');
  await tips.tap();
  await tips.expect.text('Hide search tips');
  expect(await ui.snapshotHtml()).toContain('1. e4 e5 2.Nf3');
  await tips.tap();
  for (const [query, ply] of [
    ['1. e4 e5 2.Nf3', 3],
    ['1... e5', 2],
    ['5...Nf6', 10],
    ['1.e4! {Center} (1.d4 d5 (1...Nf6)) e5 $1 2.Nf3!? Nf6 *', 4],
  ] as const) {
    await search.clear();
    await search.input(query);
    await record.expect.text('Move ' + ply, { exact: false });
    await record.tap();
    await ui.get('game-history-review-move').expect.visible();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
      publicPosition(playedRulesOf(game).replay(history, ply))
    );
    await dismissReviewReport(ui);
    await ui.get(Handles.navBack).tap();
  }
  for (const query of [
    '2... e5',
    '1. e4 e5 3.Nf3',
    '1.d4 (1.e4 e5)',
    '1.e4 {oops',
  ]) {
    await search.clear();
    await record.expect.visible();
    await search.input(query);
    await record.expect.hidden();
  }
}, 120_000);

import { expect, test } from 'bun:test';
import {
  openGameHistory,
  reviewGameSessionMove,
} from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' opens a line saved on the result screen from the same game in History', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'postgame notebook');
    const history = game.fixtures.firstSideVictory;
    await s.apply(establishGameSession, id, { history });
    await s.advanceTime(2_000);
    const ui = await s.read(actorUi, 'alice');
    await s.apply(reviewGameSessionMove, 'alice', 1);
    await ui.get('companion-analysis-open').tap();
    const recorded = ui.get('companion-analysis-recorded');
    await recorded.tap();
    await recorded.tap();
    const line = game.fixtures.firstSideVictoryLabels.slice(1, 3).join(' · ');
    const path = ui.get('companion-analysis-path');
    await path.expect.text(line);
    await ui.get('companion-line-save').tap();
    await ui.get('companion-line-saved').expect.text('Saved lines (1)');
    await ui.get('companion-analysis-close').tap();
    await ui.get('game-session-back-to-live').tap();

    await s.apply(openGameHistory, 'alice');
    await s.apply(openGameHistoryRecord, 'alice');
    const final = present(
      await s.read(gameHistoryReviewPosition, 'alice'),
      'completed replay'
    );
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    await ui.get('companion-analysis-open').tap();
    await ui.get('companion-line-saved').tap();
    await ui.get('companion-line-restore').expect.text(line);
    await ui.get('companion-line-restore').tap();
    await path.expect.text(line);
    await ui.get('companion-rehearse-start').expect.visible();
    await ui.get('companion-analysis-close').tap();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  }, 120_000);
}

import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { gameHistoryReviewPosition } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import {
  playedRules,
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from '../../conformance-world';
import { dismissReviewReport } from '../../open-replay';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(
  import.meta.path,
  (game) => {
    test('a player opens a weekly standing and reviews the scoring game', async () => {
      await using s = await openConformanceHarness();
      const { firstSideVictory, setups, knownDeal } = game.fixtures;
      await s.apply(establishGameSession, game.shared.id, {
        history: firstSideVictory,
        ...(setups ? { setups } : {}),
        ...(knownDeal ? { draws: knownDeal.draws } : {}),
      });
      await s.apply(openGameHistory, 'alice');
      const ui = await s.read(actorUi, 'alice');
      await ui.get('game-history-weekly').tap();
      const leader = ui.get('weekly-player');
      await leader.expect.text('3 points', { exact: false });
      await leader.tap();
      await ui.get('weekly-summary').expect.text('1 win', { exact: false });
      const result = ui.get('weekly-result');
      await result.expect.text('3 points', { exact: false });
      await result.tap();
      await ui.get('game-history-review-move').expect.visible();
      const rules = setups
        ? playedRules(game.shared.turnGame.rules, setups, 'reveal-on-victory')
        : playedRulesOf(game);
      const expected = rules.replay(firstSideVictory, firstSideVictory.length);
      expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
        publicPosition(expected)
      );
      await dismissReviewReport(ui);
      await ui.get(Handles.navBack).tap();
      await result.expect.visible();
    }, 120_000);
  },
  ['vs-human']
);

import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

type Harness = Awaited<ReturnType<typeof openConformanceHarness>>;
type Ui = Awaited<ReturnType<typeof actorUi>>;

async function seekWhileThinking(
  s: Harness,
  ui: Ui,
  labels: readonly string[]
) {
  const path = ui.get('companion-analysis-path');
  const root = present(await path.text(), 'empty variation');
  const first = present(labels[0], 'first move');
  const recorded = ui.get('companion-analysis-recorded');
  const start = ui.get('companion-opponent-start');
  await recorded.tap();
  await start.tap();
  await recorded.tap();
  await path.expect.text(labels.slice(0, 2).join(' · '));
  await ui.get('companion-opponent-stop').expect.visible();
  await recorded.expect.hidden();

  const step = ui.get('companion-analysis-step-1');
  await step.tap();
  await path.expect.text(first);
  expect(await step.attribute('aria-current')).toBe('step');
  await start.expect.visible();
  await s.advanceTime(2_000);
  await path.expect.text(first);
  await ui.get('companion-analysis-reset').tap();
  await path.expect.text(root);
  expect(await step.attribute('aria-current')).toBeNull();
  await ui.get('companion-analysis-next').tap();
  await path.expect.text(first);
  await ui.get('companion-analysis-step-2').tap();
  await path.expect.text(labels.slice(0, 2).join(' · '));
  await recorded.tap();
  await path.expect.text(labels.join(' · '));
  await ui.get('companion-analysis-ending').expect.visible();
}

async function revisitBranches(ui: Ui, labels: readonly string[]) {
  const path = ui.get('companion-analysis-path');
  const first = present(labels[0], 'first move');
  const fork = ui.get('companion-analysis-step-1');
  const ending = ui.get('companion-analysis-ending');
  await fork.tap();
  await path.expect.text(first);
  await ending.expect.hidden();
  await ui.get('companion-analysis-end').tap();
  await path.expect.text(labels.join(' · '));
  await ending.expect.visible();

  await fork.tap();
  await ui.get('companion-analysis-legal').tap();
  const choice = ui.get('companion-analysis-choice');
  const alternative = present(await choice.text(), 'legal alternative');
  expect(alternative).not.toBe(labels[1]);
  await choice.tap();
  const branch = first + ' · ' + alternative;
  await path.expect.text(branch);
  await ui.get('companion-analysis-step-2').expect.text(alternative);
  await ui.get('companion-analysis-recorded').expect.hidden();
  await ui.get('companion-analysis-step-3').expect.hidden();
  await ui.get('companion-analysis-undo').tap();
  await path.expect.text(first);
  await ui.get('companion-analysis-close').tap();
  await ui.get('companion-analysis-open').tap();
  await path.expect.text(first);
  await ui.get('companion-analysis-next').tap();
  await path.expect.text(branch);

  await fork.tap();
  const reply = ui.get('companion-analysis-reply');
  await reply.expect.text(present(labels[1], 'original reply'));
  await reply.tap();
  await path.expect.text(labels.slice(0, 2).join(' · '));
  const last = ui.get('companion-analysis-step-3');
  await last.expect.text(present(labels[2], 'winning move'));
  await last.tap();
  await path.expect.text(labels.join(' · '));
  expect(await last.attribute('aria-current')).toBe('step');
  await ending.expect.visible();
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' navigates tried moves, cancels computer replies and preserves recorded play', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'analysis navigation');
    const history = game.fixtures.firstSideVictory;
    const labels = game.fixtures.firstSideVictoryLabels.slice(-3);
    const rules = playedRulesOf(game);
    await s.apply(establishGameSession, game.shared.id, { history });
    await s.apply(openGameHistory, 'alice');
    await s.apply(openGameHistoryRecord, 'alice');
    const ui = await s.read(actorUi, 'alice');
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    for (const _move of labels) await ui.get('game-history-review-back').tap();
    await ui.get('companion-analysis-open').tap();
    await seekWhileThinking(s, ui, labels);
    await revisitBranches(ui, labels);
    await ui.get('companion-analysis-close').tap();

    const root = history.length - labels.length;
    for (let ply = root; ply <= history.length; ply++) {
      if (ply > root) await ui.get('game-history-review-forward').tap();
      expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(
        publicPosition(rules.replay(history, ply))
      );
    }
  }, 120_000);
}

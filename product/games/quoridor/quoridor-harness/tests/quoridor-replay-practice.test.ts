import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { goBackInGame } from '@product/game-session-harness/game-navigation';
import { reviewLatestGameSession } from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { QUORIDOR_FOUR_PLAYABLE } from '@product/quoridor-harness/quoridor-playable';
import {
  quoridorFourRules,
  quoridorHillRules,
  quoridorRules,
} from '@product/quoridor-shared/quoridor-rules';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import { openHarness } from './open-quoridor-harness';

const retries = [
  {
    rules: quoridorRules,
    history: 'e2 e8 e3 e7 e4 e6 e5 e4 e6 e3 e7 e2 e8 d2 e9'.split(' '),
    actor: 'bob',
    grade: 'black-miss',
    ply: 14,
    pawn: 'e2',
    player: 'North gold diamond',
    target: 'e1',
  },
  {
    rules: quoridorFourRules,
    history: QUORIDOR_FOUR_PLAYABLE.fixtures.firstSideVictory,
    actor: 'dave',
    grade: 'blue-inaccuracy',
    ply: 4,
    pawn: 'i5',
    player: 'East black square',
    target: 'h5',
  },
  {
    rules: quoridorHillRules,
    history: 'e2 b5 e8 h5 e3 c5 e7 g5 e4 d5 e6 f5 e3 c5 e7 e5'.split(' '),
    actor: 'carol',
    grade: 'red-miss',
    ply: 15,
    pawn: 'e6',
    player: 'North green triangle',
    target: 'e5',
  },
];

for (const {
  rules,
  history,
  actor,
  grade,
  ply,
  pawn,
  player,
  target,
} of retries) {
  test(`${rules.id} retries the move in the recap and returns to that move in history`, async () => {
    await using s = await openHarness({ seed: 1 });
    await s.apply(establishGameSession, rules.id, { history });
    await s.read(bringToFront, actor);
    await s.apply(reviewLatestGameSession, actor);
    const ui = await s.read(actorUi, actor);
    await ui.get('companion-review-open').tap();
    await s.advanceTime(2_000);
    await ui
      .get('companion-review-headline')
      .expect.text(`Revisit move ${ply} `, { exact: false });
    await ui.get('review-grade-' + grade).tap();
    const selected = rules.replay(history, ply);
    expect(await s.read(gameHistoryReviewPosition, actor)).toBe(selected);
    await ui.get('game-session-commands').tap();
    await ui.get('game-history-practice').tap();
    await ui.get('study-board').expect.visible();
    expect(await ui.get('quoridor-exercise').text()).toContain(
      `Retry move ${ply}`
    );
    expect(
      await ui.get('study-board-action-' + pawn).attribute('aria-label')
    ).toContain(player);
    await ui.get('study-board-action-' + target).tap();
    expect(
      await ui.get('study-board-action-' + target).attribute('aria-label')
    ).toContain(player);
    await s.apply(goBackInGame, actor);
    expect(await s.read(gameHistoryReviewPosition, actor)).toBe(selected);
  }, 120_000);
}

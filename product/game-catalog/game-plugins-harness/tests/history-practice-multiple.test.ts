import { expect, test } from 'bun:test';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { agreeToRematch } from '@product/game-session-harness/game-session-controls';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { letTimePass } from '@product/test-world-harness/actions';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { dismissReviewReport } from './open-replay';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof actorUi>>;
const chess = turnConformanceGameOf({ id: 'chess' }, 'practice across games');
const original = chess.fixtures.firstSideVictory;
const rematch = ['d2d4', 'd7d5'] as const;

async function finishTwoGames(s: OpenHarness) {
  await s.apply(establishGameSession, 'chess', { history: original });
  await s.advanceTime(1_000);
  await s.apply(agreeToRematch, 'alice', 'bob');
  await s.apply(makeGameSessionMove, 'bob', 'chess', rematch[0]);
  await s.apply(makeGameSessionMove, 'alice', 'chess', rematch[1]);
  await s.apply(configureGameSessionChoice, 'bob', { operation: 'resign' });
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  return s.read(actorUi, 'alice');
}

async function scheduleReply(ui: Ui, opening: string, reply: string) {
  const search = ui.get('game-history-search');
  await search.input('1.' + opening);
  const record = ui.get('game-history-record');
  await record.expect.text('Move 1', { exact: false });
  await record.tap();
  await dismissReviewReport(ui);
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-analysis-path').expect.text(reply);
  await ui.get('companion-line-save').tap();
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-rehearse-start').tap();
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-exit').tap();
  await ui
    .get('companion-line-progress-black')
    .expect.text('Review now', { exact: false });
  await ui.get('companion-analysis-close').tap();
  await ui.get(Handles.navBack).tap();
  await search.clear();
}

async function checkEmpty(ui: Ui, message: string) {
  await ui.get('history-practice-empty').expect.text(message, { exact: false });
  await ui.get('history-practice-start').expect.hidden();
}

async function closePractice(ui: Ui) {
  await ui.get('history-practice-close').tap();
  await ui.get(Handles.navBack).tap();
  await ui.get('game-history-record').expect.visible();
}

async function checkOpponent(s: OpenHarness) {
  await s.read(bringToFront, 'bob');
  await s.apply(openGameHistory, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('history-menu').tap();
  await bob.get('history-practice-open').tap();
  await checkEmpty(bob, 'No exercises due. To schedule a review');
  await closePractice(bob);
  await s.read(bringToFront, 'alice');
}

async function checkExercise(ui: Ui, moves: readonly string[]) {
  const board = 'companion-analysis-board';
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('Play as Black. Move 1 of 1. Replies play automatically.');
  await ui.get('companion-analysis-path').expect.hidden();
  await ui.get('companion-line-restore').expect.hidden();
  await ui.get('companion-rehearse-play').expect.hidden();
  await ui.get('companion-rehearse-complete').expect.hidden();
  await ui.get('companion-rehearse-solution').expect.hidden();
  await ui.get('history-practice-next').expect.hidden();
  const probe = present(await ui.get(board + '-probe').text(), 'chess board');
  const state: unknown = JSON.parse(probe);
  expect(state).toMatchObject({
    fen: chess.shared.turnGame.rules.replay(moves, 1),
    orientation: 'black',
    interactive: true,
  });
  return board;
}

async function recall(ui: Ui, moves: readonly string[]) {
  const board = await checkExercise(ui, moves);
  await chess.shared.automation.turns.perform(
    ui,
    board,
    present(moves[1], 'reply')
  );
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-complete').expect.hidden();
}

test('Chess History practices the oldest due reply first and refreshes across a rematch', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const ui = await finishTwoGames(s);
  await scheduleReply(ui, 'e4', 'e5');
  await s.advanceTime(5_000);
  await scheduleReply(ui, 'd4', 'd5');
  await checkOpponent(s);
  await ui.get('history-menu').tap();
  await ui.get('history-practice-open').tap();
  const page = await s.read(actorPage, 'alice');
  const start = ui.get('history-practice-start');
  const back = ui.get('history-practice-return');
  await start.expect.visible();
  expect(page.textContent).toContain('2 exercises due · Game 1 of 2');
  const skip = ui.get('history-practice-skip');
  await skip.tap();
  expect(page.textContent).toContain('2 exercises due · Game 2 of 2');
  await skip.tap();
  expect(page.textContent).toContain('2 exercises due · Game 1 of 2');
  await skip.tap();
  await start.tap();
  await checkExercise(ui, rematch);
  await back.tap();
  await skip.expect.visible();
  expect(page.textContent).toContain('2 exercises due · Game 1 of 2');
  await start.tap();
  await recall(ui, original);
  await back.tap();
  await start.expect.visible();
  await skip.expect.hidden();
  expect(page.textContent).toContain('1 exercise due · Game 1 of 1');
  await start.tap();
  await recall(ui, rematch);
  await back.tap();
  const caughtUp = 'All caught up. Next review on this device';
  await checkEmpty(ui, caughtUp);
  await s.apply(letTimePass, 86_400_000 - 60_000);
  await checkEmpty(ui, caughtUp);
  await s.advanceTime(60_000);
  await skip.expect.visible();
  expect(page.textContent).toContain('2 exercises due · Game 1 of 2');
  await ui.get('history-practice-empty').expect.hidden();
  await start.tap();
  await recall(ui, original);
  const next = ui.get('history-practice-next');
  await next.expect.text('Next due exercise');
  await ui.get('companion-rehearse-solution').tap();
  await ui.get('companion-rehearse-complete').expect.text('e5');
  await next.tap();
  await recall(ui, rematch);
  await ui
    .get('history-practice-finished')
    .expect.text(caughtUp, { exact: false });
  await next.expect.hidden();
  await back.tap();
  await checkEmpty(ui, caughtUp);
  await closePractice(ui);
}, 120_000);

import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-history-review';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openAnalysis, openReplay } from './open-replay';
import { present } from './present-value';

type Harness = Awaited<ReturnType<typeof openConformanceHarness>>;
type Ui = Awaited<ReturnType<typeof openReplay>>;

async function openPracticeReplay(s: Harness, id: string) {
  const game = turnConformanceGameOf({ id }, 'practice against the computer');
  const history = game.fixtures.firstSideVictory;
  await s.apply(establishGameSession, game.shared.id, { history });
  const ui = await openReplay(s, 'alice');
  const ending = present(
    await s.read(gameHistoryReviewPosition, 'alice'),
    'recorded final position'
  );
  await ui.get('game-history-review-first').tap();
  const original = present(
    await s.read(gameHistoryReviewPosition, 'alice'),
    'original replay position'
  );
  await openAnalysis(ui);
  return {
    ui,
    original,
    ending,
    first: present(game.fixtures.firstSideVictoryLabels[0], 'first move'),
  };
}

async function undoWhileThinking(s: Harness, ui: Ui, first: string) {
  const path = ui.get('companion-analysis-path');
  await path.expect.visible();
  const root = present(await path.text(), 'empty variation');
  await ui.get('companion-opponent-start').tap();
  await checkDifficulty(ui);
  await ui.get('companion-analysis-recorded').tap();
  await path.expect.text(first);
  await ui.get('companion-analysis-recorded').expect.hidden();
  await ui.get('companion-analysis-undo').tap();
  await path.expect.text(root);
  await s.advanceTime(2_000);
  await path.expect.text(root);
  await ui.get('companion-opponent-start').expect.visible();
}

async function checkDifficulty(ui: Ui) {
  const medium = ui.get('companion-opponent-medium');
  expect(await medium.attribute('aria-pressed')).toBe('true');
  for (const name of ['easy', 'hard']) {
    const option = ui.get('companion-opponent-' + name);
    await option.tap();
    expect(await option.attribute('aria-pressed')).toBe('true');
    expect(await medium.attribute('aria-pressed')).toBe('false');
  }
  await medium.tap();
  expect(await medium.attribute('aria-pressed')).toBe('true');
}

async function playRound(s: Harness, ui: Ui, first: string, count: number) {
  const path = ui.get('companion-analysis-path');
  const turn = ui.get('companion-analysis-turn');
  const initialTurn = present(await turn.text(), 'side to move');
  const start = ui.get('companion-opponent-start');
  const stop = ui.get('companion-opponent-stop');
  await start.tap();
  await stop.expect.visible();
  await ui.get('companion-analysis-recorded').tap();
  await path.expect.text(first);
  for (let step = 0; step < 4; step++) await s.advanceTime(500);
  const line = present(await path.text(), 'computer replies');
  const moves = line.split(' · ');
  expect(moves[0]).toBe(first);
  expect(moves).toHaveLength(count);
  await turn.expect.text(initialTurn);
  await stop.expect.visible();
  await s.advanceTime(2_000);
  await path.expect.text(line);
  await stop.tap();
  await start.expect.visible();
  await path.expect.text(line);
  return line;
}

async function revisitComputerLine(
  s: Harness,
  ui: Ui,
  first: string,
  line: string
) {
  const path = ui.get('companion-analysis-path');
  const start = ui.get('companion-opponent-start');
  const step = ui.get('companion-analysis-step-1');
  const tip = ui.get('companion-analysis-step-' + line.split(' · ').length);
  expect(await tip.attribute('aria-current')).toBe('step');
  expect(await step.attribute('aria-label')).toContain(first);
  await step.key('enter');
  await path.expect.text(first);
  expect(await step.attribute('aria-current')).toBe('step');
  await ui.get('companion-analysis-reply').expect.hidden();
  const reply = present(line.split(' · ')[1], 'first computer reply');
  await ui
    .get('companion-analysis-next')
    .expect.text('Next in line · ' + reply);
  await ui.get('companion-analysis-suggest').tap();
  await ui.get('companion-analysis-reason').expect.visible();
  await tip.tap();
  await ui.get('companion-analysis-reason').expect.hidden();
  await path.expect.text(line);
  await ui.get('companion-analysis-reset').tap();
  await start.tap();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-opponent-stop').expect.visible();
  await ui.get('companion-analysis-end').tap();
  await start.expect.visible();
  await s.advanceTime(2_000);
  await path.expect.text(line);
}

async function closeWhileThinking(s: Harness, ui: Ui, first: string) {
  await ui.get('companion-analysis-reset').tap();
  await ui.get('companion-opponent-start').tap();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-analysis-path').expect.text(first);
  await ui.get('companion-analysis-close').tap();
  await s.advanceTime(2_000);
  await openAnalysis(ui);
  await ui.get('companion-opponent-start').expect.visible();
  await s.advanceTime(2_000);
  await ui.get('companion-analysis-path').expect.text(first);
  await ui.key('escape');
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' practices one full round, cancels pending replies and keeps replay intact', async () => {
    await using s = await openConformanceHarness();
    const { ui, original, first, ending } = await openPracticeReplay(s, id);
    await undoWhileThinking(s, ui, first);
    const line = await playRound(s, ui, first, id === 'quoridor-hill' ? 4 : 2);
    await ui.get('companion-analysis-close').tap();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(original);
    await openAnalysis(ui);
    await ui.get('companion-analysis-path').expect.text(line);
    await revisitComputerLine(s, ui, first, line);
    await closeWhileThinking(s, ui, first);
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(original);
    await ui.get('game-history-review-last').tap();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(ending);
  }, 120_000);
}

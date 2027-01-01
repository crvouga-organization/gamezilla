import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplay } from './open-replay';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof openReplay>>;
type Game = ReturnType<typeof turnConformanceGameOf>;

async function expectDueChoice(ui: Ui, available: boolean) {
  await ui.get('companion-practice-open').tap();
  const due = ui.get('companion-practice-due');
  if (available) await due.expect.visible();
  else await due.expect.hidden();
  await ui.get('companion-practice-close').tap();
}

async function startDueChoice(ui: Ui) {
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-practice-due').tap();
}

async function saveTwoMoves(ui: Ui, game: Game) {
  await ui.get('companion-analysis-open').tap();
  const recorded = ui.get('companion-analysis-recorded');
  await recorded.tap();
  await recorded.tap();
  const line = game.fixtures.firstSideVictoryLabels.slice(1, 3).join(' · ');
  await ui.get('companion-analysis-path').expect.text(line);
  await ui.get('companion-line-save').tap();
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await ui.get('companion-line-progress').expect.hidden();
  await expectDueChoice(ui, false);
  return line;
}

async function requestHelp(ui: Ui, side: string) {
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-rehearse-start-' + side).tap();
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-play').tap();
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('Line complete with help.', { exact: false });
  await ui.get('companion-rehearse-exit').tap();
  await ui
    .get('companion-line-progress-' + side)
    .expect.text('Review now', { exact: false });
  await ui.get('companion-line-progress-black').expect.hidden();
  await expectDueChoice(ui, true);
  await ui.get('companion-analysis-close').tap();
}

async function checkReplyBoard(ui: Ui, game: Game) {
  const board = 'companion-analysis-board';
  await ui.get(board).expect.visible();
  if (game.shared.id === 'chess') {
    const probe = present(await ui.get(board + '-probe').text(), 'chess board');
    const drawn: unknown = JSON.parse(probe);
    expect(drawn).toMatchObject({
      fen: game.shared.turnGame.rules.replay(game.fixtures.firstSideVictory, 2),
      orientation: 'white',
    });
  } else if (game.shared.id === 'connect-four') {
    const discs = present(await ui.get(board).text(), 'disc layout');
    expect(discs).toContain('Column 1, row 1: Red circle');
    expect(discs).toContain('Column 2, row 1: Yellow diamond');
    expect(discs.match(/Red circle|Yellow diamond/g)).toHaveLength(2);
  } else {
    const pawn = (square: string) =>
      ui.get(board + '-action-' + square).attribute('aria-label');
    expect(await pawn('e2')).toContain('South red circle');
    if (game.shared.id === 'quoridor-hill') {
      expect(await pawn('a4')).toContain('West gold diamond');
      expect(await pawn('e9')).toContain('North green triangle');
      expect(await pawn('i5')).toContain('East black square');
    } else expect(await pawn('d9')).toContain('North gold diamond');
  }
}

async function practiceDue(ui: Ui, game: Game, player: string) {
  await ui.get('game-history-review-first').tap();
  await ui.get('companion-analysis-open').tap();
  const path = ui.get('companion-analysis-path');
  const due = ui.get('companion-practice-due');
  await due.expect.text('Practice due lines');
  await path.expect.text('Try a move on the board.');
  await ui.get('companion-line-restore').expect.hidden();
  await ui.get('companion-analysis-step-1').expect.hidden();
  await due.tap();
  await ui
    .get('companion-rehearse-prompt')
    .expect.text(`Play as ${player}. Move 2 of 2. Replies play automatically.`);
  await path.expect.hidden();
  await ui.get('companion-line-restore').expect.hidden();
  await ui.get('companion-analysis-recorded').expect.hidden();
  await ui.get('companion-rehearse-play').expect.hidden();
  await checkReplyBoard(ui, game);
  await game.shared.automation.turns.perform(
    ui,
    'companion-analysis-board',
    present(game.fixtures.firstSideVictory[2], 'recorded reply')
  );
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-exit').tap();
  await path.expect.text('Try a move on the board.');
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await due.expect.hidden();
  await ui.get('companion-analysis-close').tap();
}

async function checkSchedules(ui: Ui, side: string) {
  await ui
    .get('companion-line-progress-black')
    .expect.text('Review now', { exact: false });
  await ui
    .get('companion-line-progress-' + side)
    .expect.text('Review in 1 day', { exact: false });
}

async function openSavedLine(s: OpenHarness, id: string) {
  const game = turnConformanceGameOf({ id }, 'saved rehearsal schedule');
  await s.apply(establishGameSession, id, {
    history: game.fixtures.firstSideVictory,
  });
  const ui = await openReplay(s, 'alice');
  const position = () => s.read(gameHistoryReviewPosition, 'alice');
  const final = present(await position(), 'finished replay');
  await ui.get('game-history-review-first').tap();
  await ui.get('game-history-review-forward').tap();
  const root = present(await position(), 'replay after the opening move');
  const line = await saveTwoMoves(ui, game);
  return { ui, game, line, position, root, final };
}

async function makeBothSeatsDue(ui: Ui) {
  await requestHelp(ui, 'white');
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-rehearse-start').tap();
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-exit').tap();
  for (const side of ['white', 'black'])
    await ui
      .get('companion-line-progress-' + side)
      .expect.text('Review now', { exact: false });
}

test('two due seats keep the solution hidden between exercises and earn independent credit', async () => {
  await using s = await openConformanceHarness();
  const { ui, game, line, position, root } = await openSavedLine(s, 'chess');
  const due = ui.get('companion-practice-due');
  const prompt = ui.get('companion-rehearse-prompt');
  const solution = ui.get('companion-rehearse-solution');
  const summary = ui.get('companion-rehearse-complete');
  const exit = ui.get('companion-rehearse-exit');
  const play = (index: number) =>
    game.shared.automation.turns.perform(
      ui,
      'companion-analysis-board',
      present(game.fixtures.firstSideVictory[index], 'saved move')
    );
  await makeBothSeatsDue(ui);

  await startDueChoice(ui);
  await prompt.expect.text(
    'Play as White. Move 2 of 2. Replies play automatically.'
  );
  await play(2);
  await prompt.expect.text('You recalled the whole line.');
  await due.expect.text('Next due exercise');
  await solution.expect.text('Show solution');
  await summary.expect.hidden();
  await ui.get('companion-analysis-path').expect.hidden();
  await due.tap();
  const blackTurn = 'Play as Black. Move 1 of 2. Replies play automatically.';
  await prompt.expect.text(blackTurn);
  await summary.expect.hidden();
  await solution.expect.hidden();
  await ui.get('companion-rehearse-play').expect.hidden();

  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-play').tap();
  await prompt.expect.text('Line complete with help.', { exact: false });
  await summary.expect.hidden();
  await solution.tap();
  await summary.expect.text(line);
  await exit.tap();
  await checkSchedules(ui, 'white');
  await ui
    .get('companion-line-progress-black')
    .expect.text('2 attempts with help', { exact: false });

  await startDueChoice(ui);
  await prompt.expect.text(blackTurn);
  await play(1);
  await prompt.expect.text('You recalled the whole line.');
  await summary.expect.hidden();
  await exit.tap();
  for (const side of ['white', 'black'])
    await ui
      .get('companion-line-progress-' + side)
      .expect.text('Review in 1 day', { exact: false });
  await expectDueChoice(ui, false);
  await ui.get('companion-analysis-close').tap();
  expect(await position()).toBe(root);
}, 120_000);

for (const [id, player] of [
  ['chess', 'White'],
  ['connect-four', 'Red circle'],
  ['quoridor', 'South red circle'],
  ['quoridor-hill', 'North green triangle'],
] as const) {
  test(id +
    ' practices a due reply from another replay position and keeps separate schedules for both sides', async () => {
    await using s = await openConformanceHarness();
    const { ui, game, line, position, root, final } = await openSavedLine(
      s,
      id
    );
    const reply = id === 'quoridor-hill' ? 'red' : 'white';
    await requestHelp(ui, reply);
    expect(await position()).toBe(root);
    await practiceDue(ui, game, player);
    expect(await position()).toBe(game.shared.turnGame.rules.initial());
    await ui.get('game-history-review-forward').tap();
    await ui.get('companion-analysis-open').tap();
    await ui.get('companion-analysis-path').expect.text(line);
    await ui
      .get('companion-line-progress-' + reply)
      .expect.text('Review in 1 day', { exact: false });
    await ui.get('companion-line-progress-black').expect.hidden();
    await ui.get('companion-practice-open').tap();
    await ui.get('companion-practice-due').expect.hidden();
    await ui.get('companion-rehearse-start').tap();
    await ui.get('companion-rehearse-reveal').tap();
    await ui.get('companion-rehearse-exit').tap();
    await checkSchedules(ui, reply);

    await ui.get('companion-analysis-recorded').tap();
    await ui.get('companion-line-save').expect.visible();
    await ui.get('companion-line-progress').expect.hidden();
    await ui.get('companion-analysis-close').tap();
    expect(await position()).toBe(root);

    await ui.get('game-history-review-last').tap();
    await ui.get('companion-analysis-open').tap();
    await ui.get('companion-line-saved').tap();
    await ui.get('companion-line-restore').expect.text(line);
    await ui.get('companion-line-restore').tap();
    await ui.get('companion-analysis-path').expect.text(line);
    await checkSchedules(ui, reply);
    await ui.get('companion-analysis-close').tap();
    expect(await position()).toBe(final);
  }, 120_000);
}

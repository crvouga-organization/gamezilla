import { expect, test } from 'bun:test';
import { BATTLESHIP_HARNESS_GAME } from '@libs/battleship-harness-ts/battleship-harness-game';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { configureGameSessionChoice } from '@libs/game-session-harness-ts/game-session-ui';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof actorUi>>;
type Game = ReturnType<typeof turnConformanceGameOf>;

async function history(s: OpenHarness) {
  await s.apply(openGameHistory, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-history-record').expect.visible();
  return ui;
}

async function takeHint(ui: Ui, side: 'white' | 'black') {
  const start = 'companion-rehearse-start';
  await ui.get(side === 'white' ? start : start + '-black').tap();
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-exit').tap();
  await ui
    .get('companion-line-progress-' + side)
    .expect.text('Review now', { exact: false });
}

async function scheduleBothSeats(s: OpenHarness, ui: Ui) {
  await s.apply(openGameHistoryRecord, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-review-first').tap();
  await ui.get('companion-analysis-open').tap();
  const recorded = ui.get('companion-analysis-recorded');
  await recorded.tap();
  await recorded.tap();
  await ui.get('companion-line-save').tap();
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await takeHint(ui, 'black');
  await s.advanceTime(1_000);
  await takeHint(ui, 'white');
  await ui.get('companion-analysis-close').tap();
  await ui.get(Handles.navBack).tap();
  await ui.get('game-history-record').expect.visible();
}

async function practice(ui: Ui, game: Game, player: string, index: 0 | 1) {
  await ui.get('history-practice-start').tap();
  const board = 'companion-analysis-board';
  const prompt = ui.get('companion-rehearse-prompt');
  const question = `Play as ${player}. Move ${index + 1} of 2. Replies play automatically.`;
  await prompt.expect.text(question);
  await ui.get(board).expect.visible();
  await ui.get('game-history-review-move').expect.hidden();
  await ui.get('companion-analysis-path').expect.hidden();
  await ui.get('companion-line-restore').expect.hidden();
  await ui.get('companion-rehearse-complete').expect.hidden();
  const play = ui.get('companion-rehearse-play');
  await play.expect.hidden();
  if (index === 0) {
    await ui.get('companion-rehearse-reveal').tap();
    await play.expect.text(
      'Play ' + game.fixtures.firstSideVictoryLabels[index]
    );
    await ui.get('companion-rehearse-again').tap();
    await prompt.expect.text(question);
    await play.expect.hidden();
  }
  await game.shared.automation.turns.perform(
    ui,
    board,
    present(game.fixtures.firstSideVictory[index], 'saved move')
  );
  await prompt.expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-complete').expect.hidden();
  await ui.get('companion-rehearse-solution').expect.visible();
  await ui.get('history-practice-return').tap();
  await prompt.expect.hidden();
}

for (const [id, first, second] of [
  ['chess', 'White', 'Black'],
  ['connect-four', 'Red circle', 'Yellow diamond'],
  ['quoridor', 'South red circle', 'North gold diamond'],
  ['quoridor-hill', 'South red circle', 'West gold diamond'],
] as const) {
  test(id +
    ' opens the oldest due exercise from history and refreshes the queue after each recall', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'history practice');
    await s.apply(establishGameSession, id, {
      history: game.fixtures.firstSideVictory,
    });
    const ui = await history(s);
    await scheduleBothSeats(s, ui);
    await ui.get('history-practice-open').tap();
    const start = ui.get('history-practice-start');
    await start.expect.visible();
    expect(await ui.snapshotHtml()).toContain('2 exercises due');
    await practice(ui, game, second, 1);
    await start.expect.visible();
    expect(await ui.snapshotHtml()).toContain('1 exercise due');
    await practice(ui, game, first, 0);
    await ui.get('history-practice-empty').expect.visible();
    await start.expect.hidden();
    await ui.get('history-practice-close').tap();
    await ui.get('history-practice-empty').expect.hidden();
    await ui.get('history-practice-open').expect.visible();
    await ui.get('game-history-record').expect.visible();
  }, 120_000);
}

test('history omits practice for a completed Battleship game', async () => {
  await using s = await openConformanceHarness();
  const game = BATTLESHIP_HARNESS_GAME;
  await s.apply(establishGameSession, game.shared.id, {
    history: game.fixtures.firstSideVictory,
  });
  const ui = await history(s);
  await ui.get('history-practice-open').expect.hidden();
}, 120_000);

for (const [description, operation, moves, ending] of [
  ['cancelled after one move', 'cancel', ['e2e4'], 'Ended before a result'],
  ['resigned before the first move', 'resign', [], 'By resignation'],
] as const) {
  test('history omits practice for a Chess game ' + description, async () => {
    await using s = await openConformanceHarness();
    await s.apply(establishGameSession, 'chess', { moves });
    await s.apply(configureGameSessionChoice, 'alice', { operation });
    const ui = await history(s);
    await ui.get('game-history-record').expect.text(ending, { exact: false });
    await ui.get('history-practice-open').expect.hidden();
  }, 120_000);
}

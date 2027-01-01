import { expect, test } from 'bun:test';
import { BATTLESHIP_HARNESS_GAME } from '@product/battleship-harness/battleship-harness-game';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplayRecord } from './open-replay';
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
  await ui.get('companion-practice-open').tap();
  const start = 'companion-rehearse-start';
  await ui.get(side === 'white' ? start : start + '-black').tap();
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-exit').tap();
  await ui
    .get('companion-line-progress-' + side)
    .expect.text('Review now', { exact: false });
}

async function scheduleBothSeats(s: OpenHarness, ui: Ui) {
  await openReplayRecord(s, 'alice');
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

async function practiceSeat(ui: Ui, game: Game, player: string, index: 0 | 1) {
  const board = 'companion-analysis-board';
  const prompt = ui.get('companion-rehearse-prompt');
  const question = `Play as ${player}. Move ${index + 1} of 2. Replies play automatically.`;
  await prompt.expect.text(question);
  await ui.get(board).expect.visible();
  await ui.get('game-history-review-move').expect.hidden();
  await ui.get('companion-analysis-path').expect.hidden();
  await ui.get('companion-line-restore').expect.hidden();
  await ui.get('companion-rehearse-complete').expect.hidden();
  await ui.get('companion-rehearse-solution').expect.hidden();
  await ui.get('history-practice-next').expect.hidden();
  await ui.get('history-practice-finished').expect.hidden();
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
}

async function practice(ui: Ui, game: Game, player: string, index: 0 | 1) {
  await ui.get('history-practice-start').tap();
  await practiceSeat(ui, game, player, index);
  await ui.get('history-practice-return').tap();
  await ui.get('companion-rehearse-prompt').expect.hidden();
}

test('Chess History advances to the other side of the same line only after a clean recall', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const game = turnConformanceGameOf({ id: 'chess' }, 'practice both sides');
  await s.apply(establishGameSession, 'chess', {
    history: game.fixtures.firstSideVictory,
  });
  const ui = await history(s);
  await scheduleBothSeats(s, ui);
  await ui.get('history-menu').tap();
  await ui.get('history-practice-open').tap();
  await ui.get('history-practice-start').tap();
  const prompt = ui.get('companion-rehearse-prompt');
  const next = ui.get('history-practice-next');
  const finished = ui.get('history-practice-finished');
  await prompt.expect.text(
    'Play as Black. Move 2 of 2. Replies play automatically.'
  );
  await ui.get('companion-rehearse-reveal').tap();
  await ui.get('companion-rehearse-play').tap();
  await prompt.expect.text('Line complete with help. Try again from memory.');
  await next.expect.hidden();
  await finished.expect.hidden();
  await ui.get('companion-rehearse-again').tap();
  await practiceSeat(ui, game, 'Black', 1);
  await next.expect.text('Next due exercise');
  await finished.expect.hidden();
  await ui.get('companion-rehearse-solution').tap();
  await ui
    .get('companion-rehearse-complete')
    .expect.text(game.fixtures.firstSideVictoryLabels.slice(0, 2).join(' · '));
  await next.tap();
  await practiceSeat(ui, game, 'White', 0);
  await finished.expect.text('All caught up', { exact: false });
  await next.expect.hidden();
  await ui.get('history-practice-return').tap();
  await ui.get('history-practice-empty').expect.visible();
  await ui.get('history-practice-close').tap();
  await ui.get(Handles.navBack).tap();
  await ui.get('game-history-record').expect.visible();
}, 120_000);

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
    await ui.get('history-menu').tap();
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
    await ui.get(Handles.navBack).tap();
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
  await ui.get('history-menu').tap();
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
    await ui.get('history-menu').tap();
    await ui.get('history-practice-open').expect.hidden();
  }, 120_000);
}

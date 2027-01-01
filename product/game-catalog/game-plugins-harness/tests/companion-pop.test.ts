import { expect, test } from 'bun:test';
import { CONNECT_FOUR_PLAYABLE } from '@product/connect-four-harness/connect-four-playable';
import {
  establishGameSession,
  type GameSessionLineup,
} from '@product/game-session-harness/game-session-lineup';
import { Handles } from '@product/test-ids-shared/handles';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { openReplay } from './open-replay';

const board = 'companion-analysis-board';
const line = 'Pop 4 · 4';
type Ui = Awaited<ReturnType<typeof openReplay>>;

async function analyzeAfterTwoDrops(s: OpenHarness, lineup: GameSessionLineup) {
  await s.apply(establishGameSession, 'connect-four', lineup);
  const ui = await openReplay(s, 'alice');
  await ui.get('game-history-review-first').tap();
  await ui.get('game-history-review-forward').tap();
  await ui.get('game-history-review-forward').tap();
  await ui.get('companion-analysis-open').tap();
  await ui.get(board).expect.visible();
  return ui;
}

async function popFourthColumn(ui: Ui) {
  await ui.get('companion-pop').tap();
  const column = ui.get(board + '-column-4');
  expect(await column.attribute('aria-label')).toContain(
    'Pop bottom disc from column 4'
  );
  await column.tap();
}

async function saveAndMissPop(ui: Ui) {
  await ui.get('companion-line-save').tap();
  await ui.get('companion-line-saved').expect.text('Saved lines (1)');
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-rehearse-start').tap();
  await ui.get('companion-pop').tap();
  await ui.get('companion-drop').tap();
  await ui.get(board + '-column-4').tap();
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('That move differs from your line.', { exact: false });
  await ui.get('companion-rehearse-exit').tap();
}

async function practiceSavedLine(ui: Ui) {
  await ui.get('companion-analysis-close').tap();
  await ui.get(Handles.navBack).tap();
  await ui.get('history-menu').tap();
  await ui.get('history-practice-open').tap();
  await ui.get('history-practice-start').tap();
  await popFourthColumn(ui);
  await ui
    .get('companion-rehearse-prompt')
    .expect.text('You recalled the whole line.');
  await ui.get('companion-rehearse-solution').tap();
  await ui.get('companion-rehearse-complete').expect.text(line);
}

test('Connect Four Pop Out analyzes, rewinds and practices a recorded pop', async () => {
  await using s = await openConformanceHarness();
  const ui = await analyzeAfterTwoDrops(s, {
    configuration: 'pop-out',
    history: ['3', '3', 'p3', '3', '1', '3', '1', '3'].map(
      (step) => 'p71:' + step
    ),
  });
  const recorded = ui.get('companion-analysis-recorded');
  const path = ui.get('companion-analysis-path');
  const red = 'Column 4, row 1: Red circle';
  expect(await ui.get(board).text()).toContain(red);
  await recorded.expect.text('Play recorded move Pop 4');
  await popFourthColumn(ui);
  await path.expect.text('Pop 4');
  expect(await ui.get(board).text()).toContain(
    'Column 4, row 1: Yellow diamond'
  );
  await recorded.tap();
  await path.expect.text(line);
  await saveAndMissPop(ui);
  await ui.get('companion-analysis-undo').tap();
  await path.expect.text('Pop 4');
  await ui.get('companion-analysis-undo').tap();
  expect(await ui.get(board).text()).toContain(red);
  await recorded.expect.text('Play recorded move Pop 4');
  await practiceSavedLine(ui);
}, 120_000);

test('classic Connect Four analysis has no move mode controls', async () => {
  await using s = await openConformanceHarness();
  const ui = await analyzeAfterTwoDrops(s, {
    history: CONNECT_FOUR_PLAYABLE.fixtures.firstSideVictory,
  });
  await ui.get('companion-pop').expect.hidden();
  await ui.get('companion-drop').expect.hidden();
  await ui.get(board + '-column-1').tap();
  await ui.get('companion-analysis-path').expect.text('1');
}, 120_000);

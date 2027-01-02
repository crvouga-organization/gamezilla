import { expect, test } from 'bun:test';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { returnToOwnSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { gameFamilyOf } from '@product/test-world-harness/game-tiles';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplay } from './open-replay';
import { present } from './present-value';

type Ui = Awaited<ReturnType<typeof actorUi>>;

async function leaveRecord(ui: Ui) {
  await ui.get('game-session-commands').tap();
  await ui.get('game-history-review-back-to-list').tap();
  await ui.get('game-history-record').expect.visible();
}

async function saveAlternative(ui: Ui, labels: readonly string[]) {
  for (const _move of labels) await ui.get('game-history-review-back').tap();
  await ui.get('companion-analysis-open').tap();
  const path = ui.get('companion-analysis-path');
  const saved = ui.get('companion-line-saved');
  await saved.expect.hidden();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-analysis-legal').tap();
  const choice = ui.get('companion-analysis-choice');
  const alternative = present(await choice.text(), 'alternative reply');
  expect(alternative).not.toBe(labels[1]);
  await choice.tap();
  const first = present(labels[0], 'first move');
  const line = first + ' · ' + alternative;
  await path.expect.text(line);
  await ui.get('companion-analysis-undo').tap();
  await path.expect.text(first);
  await ui.get('companion-line-save').tap();
  await saved.expect.text('Saved lines (1)');
  await ui.get('companion-line-save').expect.hidden();
  await path.expect.text(first);
  await ui.get('companion-analysis-close').tap();
  return line;
}

async function restoreLine(ui: Ui, line: string) {
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-line-saved').tap();
  await ui.get('companion-line-restore').expect.text(line);
  await ui.get('companion-line-restore').tap();
  await ui.get('companion-analysis-path').expect.text(line);
  await ui.get('companion-analysis-recorded').expect.hidden();
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-rehearse-start').expect.visible();
  await ui.get('companion-practice-close').tap();
}

async function checkEmpty(s: OpenHarness, actor: string) {
  const ui = await openReplay(s, actor);
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-analysis-recorded').tap();
  await ui.get('companion-line-save').expect.visible();
  await ui.get('companion-line-saved').expect.hidden();
  await ui.get('companion-analysis-close').tap();
}

async function restartAndOpen(s: OpenHarness, id: string) {
  await s.apply(restartApp, 'alice');
  await s.apply(returnToOwnSpace, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get(Handles.spaceModes).isVisible()) {
    const family = await s.read(gameFamilyOf, id);
    await s.apply(openSpaceMode, 'alice', 'history', family);
    if (family !== id) await ui.get('history-mode-' + id).tap();
  }
  return openReplay(s, 'alice');
}

async function removeLine(ui: Ui, line: string) {
  await ui.get('companion-line-saved').tap();
  await ui.get('companion-line-remove').tap();
  await ui.get('companion-line-confirm').tap();
  await ui.get('companion-line-saved').expect.hidden();
  await ui.get('companion-analysis-path').expect.text(line);
  await ui.get('companion-analysis-close').tap();
}

for (const id of ['chess', 'connect-four', 'quoridor', 'quoridor-hill']) {
  test(id +
    ' restores a saved alternative across plies and a restart without changing the replay', async () => {
    await using s = await openConformanceHarness();
    const game = turnConformanceGameOf({ id }, 'saved variations');
    const history = game.fixtures.firstSideVictory;
    await s.apply(establishGameSession, id, { history });
    const position = () => s.read(gameHistoryReviewPosition, 'alice');
    const ui = await openReplay(s, 'alice');
    const final = present(await position(), 'finished replay');
    const line = await saveAlternative(
      ui,
      game.fixtures.firstSideVictoryLabels.slice(-3)
    );
    await ui.get('game-history-review-first').tap();
    const start = present(await position(), 'starting position');
    await restoreLine(ui, line);
    await ui.get('companion-analysis-close').tap();
    expect(await position()).toBe(start);
    await leaveRecord(ui);
    if (id === 'chess') await checkEmpty(s, 'bob');
    const reopened = await restartAndOpen(s, id);
    await restoreLine(reopened, line);
    await removeLine(reopened, line);
    expect(await position()).toBe(final);
    await leaveRecord(reopened);
    await checkEmpty(s, 'alice');
  }, 120_000);
}

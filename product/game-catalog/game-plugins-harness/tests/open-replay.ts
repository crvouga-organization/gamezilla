import type { Driver } from '@platform/ui-testing-shared/driver';
import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { openGameHistoryRecord } from '@product/game-session-harness/game-session-history';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export async function dismissReviewReport(ui: Driver) {
  const report = ui.get('companion-review-report');
  if (await report.isVisible()) {
    await ui.key('escape');
    await report.expect.hidden();
  }
}

export async function openReplayRecord(s: OpenHarness, actor: string) {
  await s.apply(openGameHistoryRecord, actor);
  const ui = await s.read(actorUi, actor);
  await dismissReviewReport(ui);
  return ui;
}

export async function openReplay(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  return openReplayRecord(s, actor);
}

export async function openAnalysis(ui: Driver) {
  await ui.get('companion-analysis-open').tap();
  await ui.get('companion-analysis-path').expect.visible();
}

async function openComputerChoices(ui: Driver) {
  await ui.get('companion-opponent-start').expect.hidden();
  await ui.get('companion-practice-open').tap();
  await ui.get('companion-practice-close').expect.visible();
}

export async function startComputerFromLine(ui: Driver) {
  await openComputerChoices(ui);
  await ui.get('companion-opponent-start').tap();
  await ui.get('companion-practice-close').expect.hidden();
}

export async function checkComputerChoice(ui: Driver, playable = true) {
  await openComputerChoices(ui);
  const start = ui.get('companion-opponent-start');
  if (playable) await start.expect.visible();
  else await start.expect.hidden();
  await ui.get('companion-practice-close').tap();
}

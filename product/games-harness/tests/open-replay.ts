import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import { openGameHistoryRecord } from '@product/game-session-harness/game-history-review';
import { actorUi } from '@product/app-harness/actor-ui';
import { bringToFront } from '@product/app-harness/observations';
import type { OpenHarness } from '@product/app-harness/open-harness';
import type { Driver } from '@platform/ui-testing-shared/driver';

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

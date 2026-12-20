import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import { openGameHistoryRecord } from '@libs/game-session-harness-ts/game-history-review';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';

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

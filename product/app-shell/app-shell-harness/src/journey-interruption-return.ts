import { expect } from 'bun:test';
import {
  leaveAppOutdated,
  lookForPeople,
  updateApp,
  updateRequested,
} from '@product/app-shell-harness/app-lifecycle';
import { connection, sendBugReport } from '@product/feedback-harness/delivery';
import { describeBug } from '@product/feedback-harness/draft-edits';
import { openFeedback } from '@product/feedback-harness/feedback-target';
import { readTeamBugReportsSaying } from '@product/feedback-harness/issue-observations';
import { chooseToReport } from '@product/feedback-harness/opening-gestures';
import {
  readDescription,
  readNotice,
  readOpenBugReports,
} from '@product/feedback-harness/report-observations';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { openSettings } from '@product/test-world-harness/shell-actions';
import { type Device, device } from './journey-app';
import { firstVisit } from './journey-offline-install';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';
export async function reporting(w: AppWorld, online: boolean) {
  const reports = await openFeedback(w.ctx.testId);
  const s = await w.s.read((x) => x);
  s.session.onDispose(() => reports[Symbol.asyncDispose]());
  const message = 'The board froze after I moved my knight to f3';
  const count = () => reports.read(readTeamBugReportsSaying, message);
  const steps: Transition[] = [
    via('Opens a bug report', 'App: Bug report', async () => {
      await reports.apply(connection, online);
      await reports.apply(chooseToReport);
      expect(await reports.read(readOpenBugReports)).toBe(1);
    }),
    via('Describes the bug', 'Bug report: Ready to send', async () => {
      await reports.apply(describeBug, message);
      expect(await reports.read(readDescription)).toBe(message);
    }),
    via('Sends the described bug report', 'Bug report: Sending', async () => {
      await reports.apply(sendBugReport);
      expect(await reports.read(readNotice)).toBe(online ? 'sent' : 'offline');
    }),
  ];
  const delivered = async () => {
    expect(await count()).toBe(1);
  };
  return { steps, delivered, reports, count };
}
export async function bug(w: AppWorld): Promise<Path> {
  const { steps, delivered, reports, count } = await reporting(w, false);
  return {
    steps: [
      ...steps,
      via(
        'The bug report cannot reach the team yet',
        'Bug report: Waiting to be sent',
        async () => {
          expect(await reports.read(readNotice)).toBe('offline');
          expect(await count()).toBe(0);
        }
      ),
      via(
        'The kept bug report reaches the team',
        'Bug report: Sent',
        async () => {
          await reports.apply(connection, true);
          await delivered();
        }
      ),
    ],
    ends: { 'Bug report: Sent': delivered },
  };
}
export async function update(w: AppWorld): Promise<Path> {
  const visit = await firstVisit();
  let d: Device;
  return {
    steps: [
      via(
        'Opens a fresh device offline',
        'Connection: Fresh device offline',
        async () => {
          await visit.offline();
        }
      ),
      via('Connection returns', 'App: Spaces', async () => {
        await visit.connect();
        d = await device(w);
        await d.see(H.spaceStart);
      }),
      via(
        'Opens an app update notice',
        'Connection: Update available',
        async () => {
          await w.s.apply(partition, d.id);
          await w.s.apply(leaveAppOutdated, d.id);
          await w.s.apply(restoreActorConnection, d.id);
          await w.s.apply(lookForPeople, d.id);
          await d.see(H.appUpdateRequired);
        }
      ),
      via(
        'An unsupported old app is refused',
        'Connection: Upgrade required',
        async () => {
          expect(await updateRequested(d.s, d.id)).toBe(true);
          await d.text(H.appUpdateRequired, 'Update the app');
        }
      ),
      via('Applies the required app update', 'App: Spaces', async () => {
        await w.s.apply(updateApp, d.id);
        d = await device(w, d.id);
        await d.hidden(H.appUpdateRequired);
        await d.tab(H.tabSpaces);
        await d.see(H.spaceStart);
      }),
      via('Opens Settings', 'App: Settings', async () => {
        await w.s.apply(openSettings, d.id);
        await d.see(H.soundEffectsSwitch);
      }),
    ],
    ends: {
      'Settings: Settings home': async () => {
        await d.see(H.settingsBilling);
        expect(await updateRequested(d.s, d.id)).toBe(false);
      },
    },
  };
}

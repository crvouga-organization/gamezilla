import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { settings } from '@libs/walkthrough-harness-ts/preferences';
import { journey } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';

const description = 'Settings needs a clearer label for sound effects.';
const send = 'bug-report-send';
function checkScreenshots(a: Player, expected: number) {
  return a.verify('The uploaded Settings screenshot is visible', async () => {
    const shots = a.loc('bug-report-screenshot');
    await expect(shots).toHaveCount(expected);
    await expect(shots.nth(expected - 1)).toBeVisible();
    return `${expected - 1} automatic, 1 uploaded`;
  });
}
async function reportForm(d: Director) {
  const a = await settings(d);
  const screen = await a.page.screenshot({ type: 'png' });
  let expectedScreenshots = 0;
  await d.step(
    ['form', 'Feedback', 'A'],
    'Open feedback and attach Settings',
    'Open one draft by keyboard, attach the captured screen and review the diagnostic notice',
    async () => {
      await a.loc(H.settingsReportBug).press('Enter');
      await a.see('bug-report-description');
      await a.see('bug-report-debug-info');
      await a.absent('bug-report-capturing');
      const automatic = await a.loc('bug-report-screenshot').count();
      expect(automatic).toBeLessThanOrEqual(1);
      expectedScreenshots = automatic + 1;
      await a.loc('bug-report-files').setInputFiles({
        name: 'settings.png',
        mimeType: 'image/png',
        buffer: screen,
      });
      await checkScreenshots(a, expectedScreenshots);
      await a.verify('Exactly one draft', async () => {
        await expect(a.loc('bug-report-form')).toHaveCount(1);
        return 'One form';
      });
    }
  );
  await d.step(
    ['write', 'Feedback', 'A'],
    'Describe the issue',
    'The message and current screenshot are ready to send',
    async () => {
      const text = a.page.locator('textarea:visible');
      await text.pressSequentially(description, { delay: 22 });
      await a.verify('Report text entered', async () => {
        await expect(text).toHaveValue(description);
        return description;
      });
      await a.see(send);
      await checkScreenshots(a, expectedScreenshots);
    }
  );
  return a;
}
async function receipt(d: Director, a: Player, start: () => Promise<void>) {
  await a.verify('The local API accepts the multipart submission', async () => {
    const [res] = await Promise.all([
      a.page.waitForResponse(
        (r) =>
          r.url() === d.stack.api + '/api/bug-reports' &&
          r.request().method() === 'POST',
        { timeout: 30000 }
      ),
      start(),
    ]);
    expect(res.ok()).toBe(true);
    const req = res.request();
    expect(req.headers()['content-type']).toContain('multipart/form-data');
    return (
      'HTTP ' +
      res.status() +
      ' · image selected and debug notice shown before submission'
    );
  });
}
async function deliver(d: Director) {
  const a = await reportForm(d);
  await d.step(
    ['deliver', 'Feedback', 'A'],
    'Submit the report with Enter',
    'The local service accepts the general report and the editor closes',
    async () => {
      await receipt(d, a, () => a.loc(send).press('Enter'));
      await a.absent('bug-report-description');
      await a.see(H.settingsReportBug);
    }
  );
}
async function hold(d: Director) {
  const a = await reportForm(d);
  await d.step(
    ['offline', 'Offline', 'A'],
    'Disconnect before sending',
    'The draft stays on screen while offline',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(send);
    }
  );
  await d.step(
    ['queued', 'Offline', 'A'],
    'Send without a connection',
    'The device confirms that it saved the report for later',
    async () => {
      await a.loc(send).press('Enter');
      await a.verify('Saved on device', async () => {
        await expect(
          a.page
            .getByText('Feedback saved on this device.', { exact: false })
            .first()
        ).toBeVisible();
        return 'Feedback saved on this device';
      });
      await a.absent('bug-report-description');
    }
  );
  await d.step(
    ['online', 'Recovery', 'A'],
    'Reconnect the device',
    'The same report reaches the local API without another submission',
    async () => {
      await receipt(d, a, () => a.page.context().setOffline(false));
      await a.absent(H.statusConnectionMissing);
    }
  );
}
export const reports: Plan[] = [
  {
    spec: journey({
      id: 'send-report',
      title: 'Send feedback with the keyboard',
      description:
        'Review an attached screenshot and submit a general report from Settings to the simulated local issue tracker.',
      features: ['feedback', 'settings', 'accessibility'],
      roles: ['Reporter'],
      states: ['keyboard', 'draft', 'screenshot', 'debug info', 'submitted'],
      routes: ['/', '/more'],
      sources: [
        'feedback/bug-report-accessibility',
        'feedback/screenshots',
        'feedback/debug-info',
        'feedback/receiving-bug-reports',
        'feedback/reporting-a-bug-about-one-thing',
      ],
    }),
    perform: deliver,
  },
  {
    spec: journey({
      id: 'queued-report',
      title: 'Keep feedback while offline',
      description:
        'Save a report without a connection and observe automatic delivery when the device reconnects.',
      features: ['settings', 'feedback', 'recovery'],
      roles: ['Reporter'],
      states: ['offline', 'queued', 'reconnected', 'delivered'],
      routes: ['/', '/more'],
      sources: ['feedback/delivery', 'runtime/interruption-return'],
    }),
    perform: hold,
  },
];

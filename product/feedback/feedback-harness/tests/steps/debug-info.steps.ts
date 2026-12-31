import { expect } from 'bun:test';
import {
  openSettings,
  runIntoTrouble,
  typeInApp,
  waitMinutes,
} from '@product/feedback-harness/app-controls';
import { comeBackToDraft } from '@product/feedback-harness/draft-edits';
import { readTeamBugReport } from '@product/feedback-harness/issue-observations';
import { chooseToReport } from '@product/feedback-harness/opening-gestures';
import { readToldAboutDebugInfo } from '@product/feedback-harness/report-observations';
import { Given, Then } from './world';

Given('Alice has opened Settings', (w) => w.apply(openSettings));
Given('Alice opened Settings {int} minutes ago', async (w, minutes: number) => {
  await w.apply(openSettings);
  await w.apply(waitMinutes, minutes);
});
Given(
  'Alice opened Settings {int} minutes before opening a bug report',
  async (w, minutes: number) => {
    await w.apply(openSettings);
    await w.apply(waitMinutes, minutes);
    await w.apply(chooseToReport);
  }
);
Given(
  'Alice opened Settings {int} minutes later',
  async (w, minutes: number) => {
    await w.apply(waitMinutes, minutes);
    await w.apply(openSettings);
  }
);
Given(
  'Alice has come back to the draft after {int} minutes',
  (w, minutes: number) => w.apply(comeBackToDraft, minutes)
);
Given("Alice's app has run into trouble", (w) => w.apply(runIntoTrouble));
Given('Alice has typed {string} in the app', (w, text: string) =>
  w.apply(typeInApp, text)
);
Then(
  "the team's bug report from Alice shows that Alice opened Settings",
  async (w) =>
    expect((await w.read(readTeamBugReport))?.ledUpTo).toContain('Settings')
);
Then(
  "the team's bug report from Alice does not show that Alice opened Settings",
  async (w) =>
    expect((await w.read(readTeamBugReport))?.ledUpTo).not.toContain('Settings')
);
Then(
  "the team's bug report from Alice shows the trouble the app ran into",
  async (w) =>
    expect((await w.read(readTeamBugReport))?.showsTrouble).toBe(true)
);
Then(
  "the team's bug report from Alice names Alice's device and the version of the app",
  async (w) =>
    expect(await w.read(readTeamBugReport)).toMatchObject({
      namesDevice: true,
      namesVersion: true,
    })
);
Then(
  "the team's bug report from Alice does not contain {string}",
  async (w, text: string) =>
    expect((await w.read(readTeamBugReport))?.everything).not.toContain(text)
);
Then(
  'Alice is told the bug report includes debug info and never what Alice typed',
  async (w) => expect(await w.read(readToldAboutDebugInfo)).toBe(true)
);

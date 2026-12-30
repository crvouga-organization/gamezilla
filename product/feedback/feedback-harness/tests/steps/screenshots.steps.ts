import { expect } from 'bun:test';
import {
  addFiles,
  deviceTakesNoScreenshot,
  haveScreenshots,
  removeScreenshot,
} from '@product/feedback-harness/attachments';
import { readTeamBugReport } from '@product/feedback-harness/issue-observations';
import {
  readNotice,
  readScreenshots,
} from '@product/feedback-harness/report-observations';
import { readScreenshotShowsBugReport } from '@product/feedback-harness/screenshot-marks';
import { Given, Then, When } from './world';

Given("Alice's device cannot take a screenshot", (w) =>
  w.apply(deviceTakesNoScreenshot)
);
Given('Alice has removed the screenshot', (w) => w.apply(removeScreenshot));
Given('Alice has a bug report with {int} screenshots', (w, count: number) =>
  w.apply(haveScreenshots, count)
);
When('Alice removes the screenshot', (w) => w.apply(removeScreenshot));
When('Alice adds a picture', (w) =>
  w.apply(addFiles, [{ contentType: 'image/png' }])
);
When('Alice adds a picture of {int} MB', (w, megabytes: number) =>
  w.apply(addFiles, [{ contentType: 'image/png', megabytes }])
);
Then("Alice's bug report has {int} screenshot(s)", async (w, count: number) =>
  expect(await w.read(readScreenshots)).toBe(count)
);
Then(
  'the screenshot shows the app as it was before the bug report opened',
  async (w) => expect(await w.read(readScreenshotShowsBugReport)).toBe(false)
);
Then(
  "the team's bug report from Alice has {int} screenshot(s)",
  async (w, count: number) =>
    expect((await w.read(readTeamBugReport))?.screenshots).toBe(count)
);
Then('Alice is told a bug report carries at most 4 screenshots', async (w) =>
  expect(await w.read(readNotice)).toBe('too-many')
);
Then('Alice is told a picture can be up to 5 MB', async (w) =>
  expect(await w.read(readNotice)).toBe('too-large')
);

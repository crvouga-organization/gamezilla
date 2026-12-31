import { expect } from 'bun:test';
import {
  readHeardControls,
  readHeardNotice,
  readHeardScreenshots,
  readKeyboardBeforeOpening,
  readKeyboardInBugReport,
  readKeyboardOnDescription,
  readKeyboardPlace,
  readKeyboardStops,
  readKeyboardVisits,
} from '@product/feedback-harness/accessibility-observations';
import { describeBug } from '@product/feedback-harness/draft-edits';
import {
  listenToApp,
  moveKeyboardThroughBugReport,
  useKeyboardAlone,
} from '@product/feedback-harness/opening-gestures';
import { readHeardAttachments } from '@product/feedback-harness/report-observations';
import { Given, Then, When } from './world';

Given('Alice is using the keyboard alone', (w) => w.apply(useKeyboardAlone));
Given('Alice is listening to the app', (w) => w.apply(listenToApp));
When('Alice moves the keyboard through the bug report', (w) =>
  w.apply(moveKeyboardThroughBugReport)
);
When('Alice describes the bug as {string}', (w, description: string) =>
  w.apply(describeBug, description)
);
Then("Alice's keyboard is in the bug report", async (w) =>
  expect(await w.read(readKeyboardInBugReport)).toBe(true)
);
Then(
  "Alice's keyboard reaches every control of the bug report once, in the order they are shown",
  async (w) => {
    const shown = await w.read(readKeyboardStops);
    expect(shown).not.toEqual([]);
    expect(await w.read(readKeyboardVisits)).toEqual(shown);
  }
);
Then("Alice's keyboard stays on the description", async (w) =>
  expect(await w.read(readKeyboardOnDescription)).toBe(true)
);
Then(
  "Alice's keyboard is back where it was before Alice opened the bug report",
  async (w) => {
    const before = await w.read(readKeyboardBeforeOpening);
    expect(before).not.toBeNull();
    expect(await w.read(readKeyboardPlace)).toBe(before);
  }
);
Then('Alice hears what every control of the bug report does', async (w) => {
  const heard = await w.read(readHeardControls);
  expect(heard.controls).not.toEqual([]);
  expect(heard.problems).toEqual([]);
});
Then(
  'Alice hears that the bug report has {int} screenshots',
  async (w, count: number) =>
    expect(await w.read(readHeardScreenshots)).toBe(count)
);
Then(
  'Alice hears that the bug report has {int} attachment(s)',
  async (w, count: number) =>
    expect(await w.read(readHeardAttachments)).toBe(count)
);
Then('Alice hears that the team has the bug report', async (w) =>
  expect(await w.read(readHeardNotice)).toBe('sent')
);
Then(
  'Alice hears that the bug report will be sent when Alice is back online',
  async (w) => expect(await w.read(readHeardNotice)).toBe('offline')
);
Then(
  'Alice hears that the bug report needs a description before it is sent',
  async (w) => expect(await w.read(readHeardNotice)).toBe('describe')
);

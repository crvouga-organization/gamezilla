import { expect } from 'bun:test';
import { applicationCondition } from '@product/feedback-harness/app-controls';
import {
  chooseToReport,
  closeBugReport,
  holdFingersStill,
  liftFingersEarly,
  threeFingerPress,
} from '@product/feedback-harness/opening-gestures';
import { readOpenBugReports } from '@product/feedback-harness/report-observations';
import { Given, Then, When } from './world';

Given("Alice's app is working", (w) =>
  w.apply(applicationCondition, 'working')
);
Given("Alice's app has crashed", (w) =>
  w.apply(applicationCondition, 'crashed')
);
Given("Alice's app stays loading", (w) =>
  w.apply(applicationCondition, 'loading')
);
Given("Alice's app cannot sign in", (w) =>
  w.apply(applicationCondition, 'cannot-sign-in')
);
Given('Alice has opened a bug report', (w) => w.apply(chooseToReport));
Given('Alice has closed the bug report', (w) => w.apply(closeBugReport));
When('Alice chooses to report a bug', (w) => w.apply(chooseToReport));
When('Alice closes the bug report', (w) => w.apply(closeBugReport));
When('Alice holds three fingers still on the app for one second', (w) =>
  w.apply(threeFingerPress)
);
When('Alice holds two fingers still on the app for one second', (w) =>
  w.apply(holdFingersStill, 2)
);
When(
  'Alice lifts three fingers from the app before one second has passed',
  (w) => w.apply(liftFingersEarly, 3)
);
Then('Alice has one bug report open', async (w) =>
  expect(await w.read(readOpenBugReports)).toBe(1)
);
Then('Alice (still )has no bug report open', async (w) =>
  expect(await w.read(readOpenBugReports)).toBe(0)
);

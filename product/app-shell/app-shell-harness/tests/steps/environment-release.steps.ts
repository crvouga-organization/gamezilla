import { expect } from 'bun:test';
import {
  environmentView,
  noteReleaseFact,
  overlapReleases,
  prepareDespiteFailure,
  runCheckedRelease,
} from '@product/app-shell-harness/environment-release-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  readPreparationPolicy,
  readReleasePolicy,
} from '../environment-release-policy';

Given('preparation of the environment cannot finish', (w) =>
  w.s.apply(noteReleaseFact, 'setup-failure')
);
When('the team prepares that environment', async (w) => {
  await w.s.apply(prepareDespiteFailure, await readPreparationPolicy());
});
Then('the team is told preparation could not finish', async (w) => {
  expect((await w.s.read(environmentView)).told).toBe(true);
});
Then('the team can still open the environment', async (w) => {
  expect((await w.s.read(environmentView)).canOpen).toBe(true);
});

Given('the release check passed for this version of the app', async (w) => {
  await w.s.apply(noteReleaseFact, 'passed');
});
Given('the release check failed for this version of the app', async (w) => {
  await w.s.apply(noteReleaseFact, 'failed');
});
When('the team puts out this version of the app', async (w) => {
  const policy = await readReleasePolicy();
  await w.s.apply(runCheckedRelease, policy);
});
Then('the release is finished', async (w) => {
  expect((await w.s.read(environmentView)).releaseState).toBe('finished');
});
Then(
  'the release is not finished because the release check failed',
  async (w) => {
    expect((await w.s.read(environmentView)).releaseState).toBe('refused');
  }
);

Given('a release check of a change is still running', (w) =>
  w.s.apply(noteReleaseFact, 'proposal')
);
When('the team starts a newer release check of that same change', async (w) => {
  await w.s.apply(overlapReleases, await readReleasePolicy());
});
Then('the earlier release check is no longer running', async (w) => {
  expect((await w.s.read(environmentView)).checkState).toBe('cancelled');
});

Given('a release check for a release is still running', async (w) => {
  await w.s.apply(noteReleaseFact, 'release-check');
});
Given('a release is unfinished', async (w) => {
  await w.s.apply(noteReleaseFact, 'unfinished');
});
When('the team starts another release', async (w) => {
  const policy = await readReleasePolicy();
  await w.s.apply(overlapReleases, policy);
});
Then("the earlier release's check is still running", async (w) => {
  expect((await w.s.read(environmentView)).checkState).toBe('running');
});
Then('the unfinished release is still unfinished', async (w) => {
  expect((await w.s.read(environmentView)).releaseState).toBe('unfinished');
});

Given('a release has started', (w) => w.s.apply(noteReleaseFact, 'started'));
When('the team stops that release', async (w) => {
  await w.s.apply(overlapReleases, await readReleasePolicy());
});
Then('that unfinished release is not undone', async (w) => {
  expect((await w.s.read(environmentView)).releaseState).toBe('unfinished');
});

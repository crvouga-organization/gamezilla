import { expect, test } from 'bun:test';
import {
  concurrentReleaseCheck,
  preparationOutcome,
} from '@product/app-shell-server/environment-release';
import {
  readPreparationPolicy,
  readReleasePolicy,
  releaseShipsOnlyMain,
} from './environment-release-policy';

// regression: workspace-preparation-warning-policy
// regression: workspace-opening-facts-ignore-run-repair
test('the system setup warning still tells the team and permits opening', async () => {
  expect(preparationOutcome(await readPreparationPolicy())).toBe(
    'told-and-open'
  );
});

// regression: reusable-verifier-inherited-cancellation
test('Release keeps its running check when another release starts', async () => {
  expect(concurrentReleaseCheck(await readReleasePolicy())).toBe('kept');
});

// regression: release-policy-reads-retired-release-check
test('Release ships only main', async () => {
  expect(await releaseShipsOnlyMain()).toBe(true);
});

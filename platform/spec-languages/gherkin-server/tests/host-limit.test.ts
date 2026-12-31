import { expect, test } from 'bun:test';

import { runFeature } from '@platform/gherkin-server/bun-test';
import { hostLimit } from '@platform/gherkin-shared/failure';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';

type World = { readonly seen: string[] };

const seen: string[] = [];
const { Given, When, Then } = stepsFor<World>();

setWorld<World>({
  create: async () => ({ seen }),
  dispose: async () => {},
});

Given('the host-limit world starts', (w) => {
  w.seen.push('start');
});
When('the host-limit step cannot run here', (w) => {
  w.seen.push('limit');
  throw hostLimit('this host cannot do that');
});
Then('the host-limit step after it runs', (w) => {
  w.seen.push('after');
});

runFeature(
  `Feature: Host limits
  Scenario: A step the host cannot run ends the scenario
    Given the host-limit world starts
    When the host-limit step cannot run here
    Then the host-limit step after it runs
`,
  {
    packageName: '@platform/gherkin',
    featureUri: 'specs/gherkin/host-limit.feature',
  },
  (name, run) => {
    test(name, async () => {
      await expect(run()).rejects.toThrow(
        'host limit: this host cannot do that'
      );
    });
  }
);

test('the scenario stopped at the host limit before the outcome', () => {
  expect(seen).toEqual(['start', 'limit']);
});

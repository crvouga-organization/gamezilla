import { expect, test } from 'bun:test';

import { runFeature } from '@platform/gherkin-server/bun-test';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';

type World = { readonly seen: string[] };

const seen: string[] = [];
const { Then } = stepsFor<World>();

setWorld<World>({
  create: async () => ({ seen }),
  dispose: async () => {},
});

Then('the skip world notes {string}', (w, name: string) => {
  w.seen.push(name);
});

runFeature(
  `Feature: Skipped scenarios
  Scenario: A scenario this host runs
    Then the skip world notes "ran"

  Scenario: A scenario this host cannot run
    Then the skip world notes "skipped"
`,
  {
    packageName: '@platform/gherkin',
    featureUri: 'specs/gherkin/skip.feature',
    skip: ['A scenario this host cannot run'],
  }
);

test('only the scenario the host runs ran', () => {
  expect(seen).toEqual(['ran']);
});

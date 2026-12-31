import { expect, test } from 'bun:test';
import { unprovenRules } from '@platform/exploratory-testing-shared/exploratory-suite';
import { tallyTarget } from './shared-tally-target';

const TARGETS = [tallyTarget(null), tallyTarget('wrong-sum')];

test('a rule that no planted defect breaks is named once', () => {
  const unproven = unprovenRules(TARGETS, [
    { breaks: 'tally.adds-up' },
    { breaks: 'tally.counts-once' },
    { breaks: 'crash' },
  ]);
  expect(unproven).toEqual([
    'tally.agrees-in-the-end',
    'tally.keeps-acknowledged',
    'tally.leaves-nothing-behind',
    'tally.members-only',
    'tally.never-goes-back',
  ]);
  expect(
    unprovenRules(
      TARGETS,
      ['tally.adds-up', 'tally.counts-once', ...unproven].map((breaks) => ({
        breaks,
      }))
    )
  ).toEqual([]);
});

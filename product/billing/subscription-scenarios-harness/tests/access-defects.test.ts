import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SUBSCRIPTION_TARGET } from '../src/subscription-target';
import { ACCESS_DEFECTS, SUBSCRIPTION_DEFECTS } from './subscription-defects';

test('every contract about subscription has a controlled defect', () => {
  const broken = new Set(SUBSCRIPTION_DEFECTS.map(({ breaks }) => breaks));
  expect([...broken].sort()).toEqual(
    SUBSCRIPTION_TARGET.invariants.map(({ id }) => id).sort()
  );
});

knownDefectSuite(ACCESS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

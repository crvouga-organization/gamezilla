import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SPACE_MEMBERSHIP_TARGET } from '../src/space-membership-target';
import { ACCESS_DEFECTS, SPACE_DEFECTS } from './space-defects';

test('every contract about people in a space has a controlled defect', () => {
  const broken = new Set(SPACE_DEFECTS.map(({ breaks }) => breaks));
  expect([...broken].sort()).toEqual(
    SPACE_MEMBERSHIP_TARGET.invariants.map(({ id }) => id).sort()
  );
});

knownDefectSuite(ACCESS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

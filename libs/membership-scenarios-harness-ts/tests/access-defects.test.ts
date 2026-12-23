import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { MEMBERSHIP_TARGET } from '../src/membership-target';
import { ACCESS_DEFECTS, MEMBERSHIP_DEFECTS } from './membership-defects';

test('every contract about membership has a controlled defect', () => {
  const broken = new Set(MEMBERSHIP_DEFECTS.map(({ breaks }) => breaks));
  expect([...broken].sort()).toEqual(
    MEMBERSHIP_TARGET.invariants.map(({ id }) => id).sort()
  );
});

knownDefectSuite(ACCESS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

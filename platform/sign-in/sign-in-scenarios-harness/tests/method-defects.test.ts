import { expect, test } from 'bun:test';
import { SIGN_IN_TARGET } from '@platform/sign-in-harness/system';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { METHOD_DEFECTS, SIGN_IN_DEFECTS } from './sign-in-defects';

test('every contract about signing in has a controlled defect', () => {
  expect(SIGN_IN_DEFECTS.map(({ breaks }) => breaks).sort()).toEqual(
    SIGN_IN_TARGET.invariants.map(({ id }) => id).sort()
  );
});

knownDefectSuite(METHOD_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

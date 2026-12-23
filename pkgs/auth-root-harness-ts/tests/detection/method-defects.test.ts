import { expect, test } from 'bun:test';
import { SIGN_IN_TARGET } from '@pkgs/auth-root-harness-ts/system';
import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { METHOD_DEFECTS, SIGN_IN_DEFECTS } from './sign-in-defects';

test('every contract about signing in has a controlled defect', () => {
  expect(SIGN_IN_DEFECTS.map(({ breaks }) => breaks).sort()).toEqual(
    SIGN_IN_TARGET.invariants.map(({ id }) => id).sort()
  );
});

knownDefectSuite(METHOD_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

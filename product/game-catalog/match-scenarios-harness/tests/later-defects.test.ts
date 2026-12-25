import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { MATCH_INVARIANTS } from '../src/invariants';
import { LATER_DEFECTS, MATCH_DEFECTS } from './match-defects';

test('every contract about a matched game has a controlled defect', () => {
  const broken = new Set(MATCH_DEFECTS.map(({ breaks }) => breaks));
  expect([...broken].sort()).toEqual(
    MATCH_INVARIANTS.map(({ id }) => id).sort()
  );
});

knownDefectSuite(LATER_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'later-5',
  minimizingReplays: 40,
});

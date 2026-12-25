import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { COMMAND_INVARIANTS } from '../src/invariants';
import { COURSE_DEFECTS, SAVE_DEFECTS } from './command-defects';
import { RIGHTS_DEFECTS } from './rights-defects';

test('every contract about commands has a controlled defect', () => {
  const planted = [...RIGHTS_DEFECTS, ...SAVE_DEFECTS, ...COURSE_DEFECTS];
  expect(new Set(planted.map(({ breaks }) => breaks))).toEqual(
    new Set(COMMAND_INVARIANTS.map(({ id }) => id))
  );
});

knownDefectSuite(SAVE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});

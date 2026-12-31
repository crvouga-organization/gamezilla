import { expect, test } from 'bun:test';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { QUESTION_RULES } from '../src/question-rules';
import { DOOR_DEFECTS } from './door-defects';
import { QUESTION_DEFECTS, QUICK_SEARCH } from './question-defects';

test('every contract about questions has a controlled defect', () => {
  const planted = [...QUESTION_DEFECTS, ...DOOR_DEFECTS];
  expect(new Set(planted.map(({ breaks }) => breaks))).toEqual(
    new Set(QUESTION_RULES.map(({ id }) => id))
  );
});

knownDefectSuite(QUESTION_DEFECTS, QUICK_SEARCH);

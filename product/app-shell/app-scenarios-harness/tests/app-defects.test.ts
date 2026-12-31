import { expect, test } from 'bun:test';
import {
  knownDefectSuite,
  sweptDefectSuite,
} from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { MODERATOR } from '@product/command-contents-harness/people';
import { APP_INVARIANTS } from '../src/app-rules';
import { APP_DEFECTS, SHOWN_FOR_LONG } from './app-defects';
import { changesOnScreen } from './changes-on-screen';

test('every contract about the apps has a controlled defect', () => {
  expect(new Set(APP_DEFECTS.map(({ breaks }) => breaks))).toEqual(
    new Set(APP_INVARIANTS.map(({ id }) => id))
  );
});

sweptDefectSuite(SHOWN_FOR_LONG, () => changesOnScreen(MODERATOR));

knownDefectSuite(APP_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});

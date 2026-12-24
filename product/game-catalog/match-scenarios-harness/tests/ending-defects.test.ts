import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ENDING_DEFECTS } from './match-defects';

knownDefectSuite(ENDING_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'ending-5',
  minimizingReplays: 40,
});

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { ENDING_DEFECTS } from './match-defects';

knownDefectSuite(ENDING_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'ending-5',
  minimizingReplays: 40,
});

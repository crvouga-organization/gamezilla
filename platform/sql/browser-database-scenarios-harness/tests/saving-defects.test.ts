import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SAVING_DEFECTS } from './browser-defects';

knownDefectSuite(SAVING_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { KEPT_DEFECTS } from './device-defects';

knownDefectSuite(KEPT_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

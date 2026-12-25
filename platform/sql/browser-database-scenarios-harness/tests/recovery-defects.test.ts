import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { RECOVERY_DEFECTS } from './browser-defects';

knownDefectSuite(RECOVERY_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

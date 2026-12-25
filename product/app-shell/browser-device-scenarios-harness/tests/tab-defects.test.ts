import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { TAB_DEFECTS } from './device-defects';

knownDefectSuite(TAB_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

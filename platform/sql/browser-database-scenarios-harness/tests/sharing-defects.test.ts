import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SHARING_DEFECTS } from './browser-defects';

knownDefectSuite(SHARING_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

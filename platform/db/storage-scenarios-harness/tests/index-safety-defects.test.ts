import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { INDEX_SAFETY_DEFECTS } from './index-defects';

knownDefectSuite(INDEX_SAFETY_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

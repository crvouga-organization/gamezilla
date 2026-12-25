import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { KEY_VALUE_DEFECTS } from './key-value-defects';

knownDefectSuite(KEY_VALUE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

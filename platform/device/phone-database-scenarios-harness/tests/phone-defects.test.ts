import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { PHONE_DEFECTS } from './phone-defects';

knownDefectSuite(PHONE_DEFECTS, {
  ...DEFECT_SEARCH,
  batches: 100,
  minimizingReplays: 10,
});

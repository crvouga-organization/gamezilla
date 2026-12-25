import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { BROADCAST_DEFECTS } from './broadcast-defects';

knownDefectSuite(BROADCAST_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

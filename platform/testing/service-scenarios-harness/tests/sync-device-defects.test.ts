import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SYNC_DEVICE_DEFECTS } from './sync-defects';

knownDefectSuite(SYNC_DEVICE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 15,
});

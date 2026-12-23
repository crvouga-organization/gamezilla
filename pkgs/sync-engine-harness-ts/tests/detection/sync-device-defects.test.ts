import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { SYNC_DEVICE_DEFECTS } from './sync-defects';

knownDefectSuite(SYNC_DEVICE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 15,
});

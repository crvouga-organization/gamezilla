import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { RECOVERY_DEFECTS } from './browser-defects';

knownDefectSuite(RECOVERY_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

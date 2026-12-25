import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { BROADCAST_DEFECTS } from './broadcast-defects';

knownDefectSuite(BROADCAST_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

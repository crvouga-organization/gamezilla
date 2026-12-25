import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { TAB_DEFECTS } from './device-defects';

knownDefectSuite(TAB_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

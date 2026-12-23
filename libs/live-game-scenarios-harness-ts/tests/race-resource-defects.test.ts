import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { RACE_RESOURCE_DEFECTS } from './race-resource-defects';

knownDefectSuite(RACE_RESOURCE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { RACE_RESOURCE_DEFECTS } from './race-resource-defects';

knownDefectSuite(RACE_RESOURCE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

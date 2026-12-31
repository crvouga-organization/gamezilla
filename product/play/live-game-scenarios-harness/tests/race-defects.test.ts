import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { DELIVERY_DEFECTS } from './delivery-defects';
import { RACE_DEFECTS } from './race-defects';

knownDefectSuite([...RACE_DEFECTS, ...DELIVERY_DEFECTS], {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

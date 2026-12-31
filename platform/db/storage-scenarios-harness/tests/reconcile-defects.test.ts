import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { RECONCILE_DEFECTS } from './reconcile-defects';

knownDefectSuite(RECONCILE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { TRANSACTION_DEFECTS } from './transaction-defects';

knownDefectSuite(TRANSACTION_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

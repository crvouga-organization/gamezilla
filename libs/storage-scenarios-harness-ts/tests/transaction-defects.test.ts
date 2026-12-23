import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { TRANSACTION_DEFECTS } from './transaction-defects';

knownDefectSuite(TRANSACTION_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { KEY_VALUE_DEFECTS } from './key-value-defects';

knownDefectSuite(KEY_VALUE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

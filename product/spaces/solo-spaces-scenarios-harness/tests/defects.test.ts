import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SOLO_DEFECTS } from './planted-defects';

knownDefectSuite(SOLO_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 10,
});

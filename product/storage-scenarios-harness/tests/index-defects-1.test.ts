import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { INDEX_DEFECTS } from './index-defects';

knownDefectSuite(
  INDEX_DEFECTS.filter((_, index) => index % 2 === 1),
  { ...DEFECT_SEARCH, minimizingReplays: 12 }
);

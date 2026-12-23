import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { INDEX_DEFECTS } from './index-defects';

knownDefectSuite(
  INDEX_DEFECTS.filter((_, index) => index % 2 === 0),
  { ...DEFECT_SEARCH, minimizingReplays: 12 }
);

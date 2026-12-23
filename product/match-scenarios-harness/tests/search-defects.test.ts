import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SEARCH_DEFECTS } from './match-defects';

knownDefectSuite(SEARCH_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'search-2',
  minimizingReplays: 40,
});

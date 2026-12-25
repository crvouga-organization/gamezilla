import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { SEARCH_DEFECTS } from './match-defects';

knownDefectSuite(SEARCH_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'search-2',
  minimizingReplays: 40,
});

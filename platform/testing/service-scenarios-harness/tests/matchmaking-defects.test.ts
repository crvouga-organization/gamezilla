import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { MATCHMAKING_DEFECTS } from './matchmaking-defects';

knownDefectSuite(MATCHMAKING_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

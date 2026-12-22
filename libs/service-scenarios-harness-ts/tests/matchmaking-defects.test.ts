import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { MATCHMAKING_DEFECTS } from './matchmaking-defects';

knownDefectSuite(MATCHMAKING_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 40,
});

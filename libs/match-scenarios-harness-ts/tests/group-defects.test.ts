import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { GROUP_DEFECTS } from './match-defects';

knownDefectSuite(GROUP_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'group-2',
  minimizingReplays: 40,
});

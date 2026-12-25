import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { GROUP_DEFECTS } from './match-defects';

knownDefectSuite(GROUP_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'group-2',
  minimizingReplays: 40,
});

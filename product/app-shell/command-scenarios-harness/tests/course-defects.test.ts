import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { COURSE_DEFECTS } from './command-defects';

knownDefectSuite(COURSE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});

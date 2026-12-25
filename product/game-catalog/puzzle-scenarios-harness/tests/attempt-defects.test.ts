import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ATTEMPT_DEFECTS } from './attempt-defects';
import { WORKSPACE_DEFECTS } from './workspace-defects';

knownDefectSuite(ATTEMPT_DEFECTS);
knownDefectSuite(WORKSPACE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 4,
  minimizingReplays: 20,
});

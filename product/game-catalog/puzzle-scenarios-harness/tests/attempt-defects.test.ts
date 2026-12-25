import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { ATTEMPT_DEFECTS } from './attempt-defects';
import { WORKSPACE_DEFECTS } from './workspace-defects';

knownDefectSuite(ATTEMPT_DEFECTS);
knownDefectSuite(WORKSPACE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 4,
  minimizingReplays: 20,
});

import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { RECORD_DEFECTS } from './match-defects';

knownDefectSuite(RECORD_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'record-5',
  minimizingReplays: 40,
});

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { RECORD_DEFECTS } from './match-defects';

knownDefectSuite(RECORD_DEFECTS, {
  ...DEFECT_SEARCH,
  seed: 'record-5',
  minimizingReplays: 40,
});

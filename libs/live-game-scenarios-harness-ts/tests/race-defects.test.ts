import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { RACE_DEFECTS } from './race-defects';

knownDefectSuite(RACE_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

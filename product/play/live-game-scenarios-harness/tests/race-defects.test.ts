import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { RACE_DEFECTS } from './race-defects';

knownDefectSuite(RACE_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

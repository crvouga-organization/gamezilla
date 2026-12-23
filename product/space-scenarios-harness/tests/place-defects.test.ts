import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { PLACE_DEFECTS } from './space-defects';

knownDefectSuite(PLACE_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

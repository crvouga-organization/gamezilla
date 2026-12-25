import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { OBJECT_DEFECTS } from './object-defects';

knownDefectSuite(OBJECT_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });

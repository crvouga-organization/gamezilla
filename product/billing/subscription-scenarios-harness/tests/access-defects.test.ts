import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ACCESS_DEFECTS } from './subscription-defects';

knownDefectSuite(ACCESS_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

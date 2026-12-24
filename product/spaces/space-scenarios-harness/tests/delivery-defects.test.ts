import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { DELIVERY_DEFECTS } from './space-defects';

knownDefectSuite(DELIVERY_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

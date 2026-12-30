import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { MONEY_DEFECTS } from './subscription-defects';

knownDefectSuite(MONEY_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

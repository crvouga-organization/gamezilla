import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { SERVER_DEFECTS } from './sign-in-defects';

knownDefectSuite(SERVER_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

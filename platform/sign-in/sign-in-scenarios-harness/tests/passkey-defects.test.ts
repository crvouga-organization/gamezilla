import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { PASSKEY_DEFECTS } from './sign-in-defects';

knownDefectSuite(PASSKEY_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { SERVER_DEFECTS } from './sign-in-defects';

knownDefectSuite(SERVER_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 20 });

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { SPACE_DEFECTS } from './space-defects';

knownDefectSuite(SPACE_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

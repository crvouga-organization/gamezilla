import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { PLACE_DEFECTS } from './space-defects';

knownDefectSuite(PLACE_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { OBJECT_DEFECTS } from './object-defects';

knownDefectSuite(OBJECT_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 12 });

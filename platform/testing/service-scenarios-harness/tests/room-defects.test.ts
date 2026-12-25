import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { DEFECT_SEARCH } from '@pkgs/exploratory-testing-shared-ts/find-defect';
import { ROOM_DEFECTS } from './room-defects';

knownDefectSuite(ROOM_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

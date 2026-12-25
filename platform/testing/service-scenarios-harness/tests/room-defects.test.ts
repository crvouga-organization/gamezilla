import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ROOM_DEFECTS } from './room-defects';

knownDefectSuite(ROOM_DEFECTS, { ...DEFECT_SEARCH, minimizingReplays: 40 });

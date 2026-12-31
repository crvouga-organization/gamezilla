import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DOOR_DEFECTS } from './door-defects';
import { QUICK_SEARCH } from './question-defects';

knownDefectSuite(DOOR_DEFECTS, QUICK_SEARCH);

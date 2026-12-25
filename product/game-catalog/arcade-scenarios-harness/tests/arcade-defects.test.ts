import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ARCADE_DEFECTS } from './arcade-defects';
import { INPUT_QUEUE_DEFECTS } from './input-queue-defects';

knownDefectSuite([...ARCADE_DEFECTS, ...INPUT_QUEUE_DEFECTS]);

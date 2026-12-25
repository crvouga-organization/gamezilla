import { knownDefectSuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { ARCADE_DEFECTS } from './arcade-defects';
import { INPUT_QUEUE_DEFECTS } from './input-queue-defects';

knownDefectSuite([...ARCADE_DEFECTS, ...INPUT_QUEUE_DEFECTS]);

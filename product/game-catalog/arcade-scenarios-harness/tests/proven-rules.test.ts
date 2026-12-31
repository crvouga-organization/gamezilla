import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ARCADE_TARGETS } from '../src/targets';
import { ARCADE_DEFECTS, MATCH_RECOVERY_DEFECTS } from './arcade-defects';
import {
  INPUT_QUEUE_DEFECTS,
  INPUT_QUEUE_RECOVERY_DEFECT,
} from './input-queue-defects';
import { LEFTOVER_DEFECT, LIFECYCLE_DEFECT } from './lifecycle-defects';
import { ONLINE_DEFECTS } from './online-defects';
import { ROOM_DEFECTS } from './room-defects';

everyRuleCanFail(ARCADE_TARGETS, [
  ...ARCADE_DEFECTS,
  ...INPUT_QUEUE_DEFECTS,
  INPUT_QUEUE_RECOVERY_DEFECT,
  LEFTOVER_DEFECT,
  LIFECYCLE_DEFECT,
  ...MATCH_RECOVERY_DEFECTS,
  ...ONLINE_DEFECTS,
  ...ROOM_DEFECTS,
]);

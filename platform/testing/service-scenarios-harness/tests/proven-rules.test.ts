import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SERVICE_TARGETS } from '../src/targets';
import { MATCHMAKING_DEFECTS } from './matchmaking-defects';
import { ROOM_DEFECTS } from './room-defects';
import { SYNC_DEVICE_DEFECTS, SYNC_SERVER_DEFECTS } from './sync-defects';

everyRuleCanFail(SERVICE_TARGETS, [
  ...MATCHMAKING_DEFECTS,
  ...ROOM_DEFECTS,
  ...SYNC_DEVICE_DEFECTS,
  ...SYNC_SERVER_DEFECTS,
]);

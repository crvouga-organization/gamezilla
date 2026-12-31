import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { LIVE_GAME_TARGETS } from '../src/targets';
import { DELIVERY_DEFECTS } from './delivery-defects';
import { RACE_DEFECTS } from './race-defects';
import { RACE_RESOURCE_DEFECTS } from './race-resource-defects';

everyRuleCanFail(LIVE_GAME_TARGETS, [
  ...DELIVERY_DEFECTS,
  ...RACE_DEFECTS,
  ...RACE_RESOURCE_DEFECTS,
]);

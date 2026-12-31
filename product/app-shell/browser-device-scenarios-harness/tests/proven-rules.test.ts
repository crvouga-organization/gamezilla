import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROWSER_DEVICE_TARGETS } from '../src/targets';
import { KEPT_DEFECTS, TAB_DEFECTS } from './device-defects';
import { SOLO_DEFECTS } from './solo-defects';

everyRuleCanFail(BROWSER_DEVICE_TARGETS, [
  ...KEPT_DEFECTS,
  ...TAB_DEFECTS,
  ...SOLO_DEFECTS,
]);

import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { INFRASTRUCTURE_TARGETS } from '../src/targets';
import { BROADCAST_DEFECTS } from './broadcast-defects';
import { KEY_VALUE_DEFECTS } from './key-value-defects';
import { OBJECT_DEFECTS } from './object-defects';

everyRuleCanFail(INFRASTRUCTURE_TARGETS, [
  ...BROADCAST_DEFECTS,
  ...KEY_VALUE_DEFECTS,
  ...OBJECT_DEFECTS,
]);

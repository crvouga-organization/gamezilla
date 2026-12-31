import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { REALTIME_TARGETS } from '../src/targets';
import { DEVICE_DEFECTS, SPACE_DEFECTS } from './space-defects';

everyRuleCanFail(REALTIME_TARGETS, [...DEVICE_DEFECTS, ...SPACE_DEFECTS]);

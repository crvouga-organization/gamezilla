import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SUBSCRIPTION_TARGETS } from '../src/targets';
import { SUBSCRIPTION_DEFECTS } from './subscription-defects';

everyRuleCanFail(SUBSCRIPTION_TARGETS, [...SUBSCRIPTION_DEFECTS]);

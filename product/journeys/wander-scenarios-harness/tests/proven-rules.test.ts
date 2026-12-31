import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { WANDER_TARGETS } from '../src/targets';
import { WANDER_DEFECTS } from './wander-defects';

everyRuleCanFail(WANDER_TARGETS, WANDER_DEFECTS);

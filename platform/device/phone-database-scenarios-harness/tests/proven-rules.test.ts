import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { PHONE_DATABASE_TARGETS } from '../src/targets';
import { PHONE_DEFECTS } from './phone-defects';

everyRuleCanFail(PHONE_DATABASE_TARGETS, PHONE_DEFECTS);

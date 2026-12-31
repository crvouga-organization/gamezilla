import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ACCOUNT_TARGETS } from '../src/targets';
import { SIGN_IN_DEFECTS } from './sign-in-defects';

everyRuleCanFail(ACCOUNT_TARGETS, [...SIGN_IN_DEFECTS]);

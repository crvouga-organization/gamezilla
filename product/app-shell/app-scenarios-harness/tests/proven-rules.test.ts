import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { APP_TARGETS } from '../src/targets';
import { APP_DEFECTS } from './app-defects';

everyRuleCanFail(APP_TARGETS, [...APP_DEFECTS]);

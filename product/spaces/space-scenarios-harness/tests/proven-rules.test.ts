import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SPACE_TARGETS } from '../src/targets';
import { SPACE_DEFECTS } from './space-defects';

everyRuleCanFail(SPACE_TARGETS, [...SPACE_DEFECTS]);

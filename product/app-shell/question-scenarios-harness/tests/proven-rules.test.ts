import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { QUESTION_TARGETS } from '../src/targets';
import { DOOR_DEFECTS } from './door-defects';
import { QUESTION_DEFECTS } from './question-defects';

everyRuleCanFail(QUESTION_TARGETS, [...QUESTION_DEFECTS, ...DOOR_DEFECTS]);

import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { QUESTION_TARGETS } from '../src/targets';
import { DOOR_DEFECTS } from './door-defects';
import { QUESTION_DEFECTS, REFUSAL_DEFECTS } from './question-defects';

everyRuleCanFail(QUESTION_TARGETS, [
  ...QUESTION_DEFECTS,
  ...REFUSAL_DEFECTS,
  ...DOOR_DEFECTS,
]);

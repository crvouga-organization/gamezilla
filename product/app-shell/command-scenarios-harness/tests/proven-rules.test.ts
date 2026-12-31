import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { COMMAND_TARGETS } from '../src/targets';
import { COURSE_DEFECTS, SAVE_DEFECTS } from './command-defects';
import { RIGHTS_DEFECTS } from './rights-defects';

everyRuleCanFail(COMMAND_TARGETS, [
  ...COURSE_DEFECTS,
  ...RIGHTS_DEFECTS,
  ...SAVE_DEFECTS,
]);

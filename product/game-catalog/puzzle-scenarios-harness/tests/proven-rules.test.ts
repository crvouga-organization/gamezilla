import { everyRuleCanFail } from '@platform/exploratory-testing-shared/exploratory-suite';
import { PUZZLE_TARGETS } from '../src/targets';
import { ATTEMPT_DEFECTS } from './attempt-defects';
import { SOLVER_DEFECTS } from './solver-defects';
import { WORKSPACE_DEFECTS } from './workspace-defects';

everyRuleCanFail(PUZZLE_TARGETS, [
  ...ATTEMPT_DEFECTS,
  ...SOLVER_DEFECTS,
  ...WORKSPACE_DEFECTS,
]);

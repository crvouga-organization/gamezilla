import { COMMAND_STEPS } from '../src/actions';
import { DURING_SAVE, testCommandFault } from './struck-commands';

testCommandFault('deadlock', (script) =>
  script.apply(COMMAND_STEPS.nextStatementMeetsDeadlock, DURING_SAVE)
);

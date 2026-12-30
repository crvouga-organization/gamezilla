import { COMMAND_STEPS } from '../src/actions';
import { testCommandFault } from './struck-commands';

testCommandFault('lost commit answer', (script) =>
  script.apply(COMMAND_STEPS.nextAnswerIsLost)
);

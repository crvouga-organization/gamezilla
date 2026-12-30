import { COMMAND_STEPS } from '../src/actions';
import { testCommandFault } from './struck-commands';

testCommandFault('duplicate request', (script) =>
  script.apply(COMMAND_STEPS.nextRequestArrivesTwice)
);

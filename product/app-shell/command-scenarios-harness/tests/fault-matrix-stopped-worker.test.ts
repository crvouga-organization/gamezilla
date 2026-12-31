import { COMMAND_STEPS } from '../src/actions';
import { DURING_SAVE, testCommandFault } from './struck-commands';

testCommandFault('stopped worker', (script) =>
  script.apply(COMMAND_STEPS.nextWorkerStops, DURING_SAVE)
);

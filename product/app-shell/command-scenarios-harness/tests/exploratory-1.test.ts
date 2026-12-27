import './fault-matrix';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { COMMAND_TARGETS } from '../src/targets';

exploratorySuite(
  COMMAND_TARGETS.filter((_, index) => index % 2 === 1),
  {
    seed: 'pull-request',
    batches: 12,
    schedulesPerBase: 2,
    scenariosPerBatch: 11,
    auditShare: 0.05,
    minimizingReplays: 20,
  }
);

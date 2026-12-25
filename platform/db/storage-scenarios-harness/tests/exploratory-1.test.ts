import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { STORAGE_TARGETS } from '../src/targets';

exploratorySuite(
  STORAGE_TARGETS.filter((_, index) => index % 2 === 1),
  {
    seed: 'pull-request',
    batches: 8,
    scenariosPerBatch: 10,
    auditShare: 0.1,
    schedulesPerBase: 10,
  }
);

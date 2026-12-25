import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROADCAST_TARGET } from '../src/broadcast-target';

exploratorySuite([BROADCAST_TARGET], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 60,
  auditShare: 0.1,
  schedulesPerBase: 10,
});

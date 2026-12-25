import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { OBJECT_TARGET } from '../src/object-target';

exploratorySuite([OBJECT_TARGET], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});

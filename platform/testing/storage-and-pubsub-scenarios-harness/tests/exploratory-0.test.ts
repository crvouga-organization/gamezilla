import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { KEY_VALUE_TARGET } from '../src/key-value-target';

exploratorySuite([KEY_VALUE_TARGET], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});

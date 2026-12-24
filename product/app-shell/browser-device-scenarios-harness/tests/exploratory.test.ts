import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROWSER_DEVICE_TARGETS } from '../src/targets';

exploratorySuite(BROWSER_DEVICE_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 10,
  auditShare: 0.1,
  schedulesPerBase: 10,
});

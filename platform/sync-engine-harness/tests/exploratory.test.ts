import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SYNC_ENGINE_TARGETS } from '../src/targets';

exploratorySuite(SYNC_ENGINE_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

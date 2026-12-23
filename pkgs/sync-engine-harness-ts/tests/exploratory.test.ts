import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { SYNC_ENGINE_TARGETS } from '../src/targets';

exploratorySuite(SYNC_ENGINE_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

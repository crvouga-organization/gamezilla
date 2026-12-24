import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';

exploratorySuite([SYNC_TARGET], {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

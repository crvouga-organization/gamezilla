import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { SYNC_TARGET } from '@pkgs/sync-engine-harness-ts/system';

exploratorySuite([SYNC_TARGET], {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

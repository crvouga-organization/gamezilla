import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { SYNC_TARGET } from '@pkgs/sync-engine-harness-ts/system';
import { SERVICE_TARGETS } from '../src/targets';

exploratorySuite(
  SERVICE_TARGETS.filter((target) => target !== SYNC_TARGET),
  { seed: 'pull-request', batches: 14, scenariosPerBatch: 25 }
);

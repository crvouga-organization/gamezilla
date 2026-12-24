import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';
import { SERVICE_TARGETS } from '../src/targets';

exploratorySuite(
  SERVICE_TARGETS.filter((target) => target !== SYNC_TARGET),
  { seed: 'pull-request', batches: 14, scenariosPerBatch: 25 }
);

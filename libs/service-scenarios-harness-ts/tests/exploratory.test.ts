import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { SERVICE_TARGETS } from '../src/targets';

exploratorySuite(SERVICE_TARGETS, {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});

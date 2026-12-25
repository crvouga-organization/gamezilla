import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { REALTIME_TARGETS } from '../src/targets';

exploratorySuite(REALTIME_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 12,
});

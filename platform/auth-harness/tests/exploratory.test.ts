import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { AUTH_TARGETS } from '../src/targets';

exploratorySuite(AUTH_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 10,
  schedulesPerBase: 20,
});

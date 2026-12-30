import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SUBSCRIPTION_TARGETS } from '../src/targets';

exploratorySuite(SUBSCRIPTION_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

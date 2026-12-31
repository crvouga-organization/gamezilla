import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ONLINE_TARGETS } from '../src/targets';

exploratorySuite(
  ONLINE_TARGETS.filter((_, index) => index % 4 === 3),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 8 }
);

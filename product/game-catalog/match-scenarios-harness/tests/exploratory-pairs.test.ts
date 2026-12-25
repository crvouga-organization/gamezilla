import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { MATCHES } from '../src/targets';

exploratorySuite([MATCHES.pairs], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 8,
});

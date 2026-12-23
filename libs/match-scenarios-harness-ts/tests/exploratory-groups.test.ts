import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { MATCHES } from '../src/targets';

exploratorySuite([MATCHES.groups], {
  seed: 'pull-request',
  batches: 8,
  scenariosPerBatch: 8,
});

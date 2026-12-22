import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { MATCH_TARGETS } from '../src/targets';

exploratorySuite(MATCH_TARGETS, {
  seed: 'pull-request',
  batches: 10,
  scenariosPerBatch: 8,
});

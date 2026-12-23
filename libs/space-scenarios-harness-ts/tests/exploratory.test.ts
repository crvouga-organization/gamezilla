import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { SPACE_TARGETS } from '../src/targets';

exploratorySuite(SPACE_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 12,
});

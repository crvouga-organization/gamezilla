import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { PUZZLE_TARGETS } from '../src/targets';

exploratorySuite(
  PUZZLE_TARGETS.filter((_, index) => index % 2 === 0),
  { seed: 'pull-request', batches: 12, scenariosPerBatch: 12 }
);

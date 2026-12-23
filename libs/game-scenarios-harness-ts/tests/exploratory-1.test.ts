import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { GAME_TARGETS } from '../src/targets';

exploratorySuite(
  GAME_TARGETS.filter((_, index) => index % 2 === 1),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 10 }
);

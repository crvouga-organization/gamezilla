import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { GAME_TARGETS } from '../src/targets';

exploratorySuite(
  GAME_TARGETS.filter((_, index) => index % 2 === 0),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 10 }
);

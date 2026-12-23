import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { MATCHMAKING_TARGETS } from '../src/targets';

exploratorySuite(MATCHMAKING_TARGETS, {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});

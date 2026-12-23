import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { MATCHMAKING_TARGETS } from '../src/targets';

exploratorySuite(MATCHMAKING_TARGETS, {
  seed: 'pull-request',
  batches: 14,
  scenariosPerBatch: 25,
});

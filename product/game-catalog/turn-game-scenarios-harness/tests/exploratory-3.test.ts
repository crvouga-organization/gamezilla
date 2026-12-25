import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { MATCHED_TARGETS, RULES_TARGETS } from '../src/targets';

exploratorySuite(
  RULES_TARGETS.filter((_, index) => index % 4 === 3),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 10 }
);
exploratorySuite(
  MATCHED_TARGETS.filter((_, index) => index % 4 === 1),
  { seed: 'pull-request', batches: 6, scenariosPerBatch: 10 }
);

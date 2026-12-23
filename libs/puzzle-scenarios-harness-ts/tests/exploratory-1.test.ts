import { exploratorySuite } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { RULES_TARGETS, WORKSPACE_TARGETS } from '../src/targets';

exploratorySuite(
  RULES_TARGETS.filter((_, index) => index % 2 === 1),
  { seed: 'pull-request', batches: 12, scenariosPerBatch: 12 }
);
exploratorySuite(
  WORKSPACE_TARGETS.filter((_, index) => index % 2 === 1),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 4, auditShare: 0.1 }
);

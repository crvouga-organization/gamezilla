import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { RULES_TARGETS, WORKSPACE_TARGETS } from '../src/targets';

export function explorePuzzles(part: 0 | 1 | 2): void {
  const inPart = (_: unknown, index: number) => index % 3 === part;
  exploratorySuite(RULES_TARGETS.filter(inPart), {
    seed: 'pull-request',
    batches: 12,
    scenariosPerBatch: 12,
  });
  exploratorySuite(WORKSPACE_TARGETS.filter(inPart), {
    seed: 'pull-request',
    batches: 10,
    scenariosPerBatch: 4,
    auditShare: 0.1,
  });
}

import type { TrackedFinding } from '@platform/exploratory-findings-server/tracked-finding';
import { inTurn } from '@product/scenario-player-harness/in-turn';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { awaitsEvidence, isKeptBy } from './replay-evidence';

export type ReplayBatch = {
  readonly findings: readonly TrackedFinding[];
  readonly cases: readonly RegressionCase[];
};

export type ReplayWork = {
  readonly findings: readonly TrackedFinding[];
  readonly corpus: readonly RegressionCase[];
  readonly turn: number;
};

export function recordedAt(
  fidelity: Fidelity,
  corpus: readonly RegressionCase[]
): readonly RegressionCase[] {
  return corpus.filter(({ replay }) => replay.scenario.fidelity === fidelity);
}

function keeps({ issue, replay }: RegressionCase) {
  return (finding: TrackedFinding): boolean =>
    isKeptBy(finding, { issue, fingerprint: replay.fingerprint ?? '' });
}

export function replayBatches(
  fidelity: Fidelity,
  { findings, corpus, turn }: ReplayWork
): readonly ReplayBatch[] {
  const waiting = findings.filter(
    (finding) =>
      finding.record.discovery.fidelity === fidelity && awaitsEvidence(finding)
  );
  const cases = recordedAt(fidelity, corpus);
  if (fidelity === 'in-process') return [{ findings: waiting, cases }];
  return inTurn(
    [
      ...waiting.map((finding) => ({
        findings: [finding],
        cases: cases.filter((known) => keeps(known)(finding)),
      })),
      ...cases
        .filter((known) => !waiting.some(keeps(known)))
        .map((known) => ({ findings: [], cases: [known] })),
    ],
    turn
  );
}

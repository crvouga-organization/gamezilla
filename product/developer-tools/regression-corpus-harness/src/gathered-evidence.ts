import type { ReplayEvidence } from '@platform/exploratory-findings-server/resolution-plan';
import type { Clock } from '@platform/clock-shared/types';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import { playEach } from './play-each';
import type { CorpusVerdict } from './regression-corpus';
import { replayCorpus } from './regression-corpus';
import type { ReplayBatch } from './replay-batches';
import { counterexamplePlays, evidenceFor } from './replay-evidence';

export type GatheredEvidence = {
  readonly evidence: readonly ReplayEvidence[];
  readonly unanswered: readonly number[];
  readonly verdicts: readonly CorpusVerdict[];
};

export type EvidenceBounds = {
  readonly fidelity: Fidelity;
  readonly clock: Clock;
  readonly longestMs: number;
};

async function evidenceOf(
  { findings, cases }: ReplayBatch,
  fidelity: Fidelity
): Promise<GatheredEvidence> {
  const verdicts = await replayCorpus(cases, fidelity);
  const played = await playEach(counterexamplePlays(findings, fidelity));
  const answers = findings.map((finding) => ({
    number: finding.issue.number,
    answer: evidenceFor(
      finding,
      played.flatMap(({ subject, replayed }) =>
        subject === finding ? [replayed] : []
      ),
      verdicts
    ),
  }));
  return {
    verdicts,
    evidence: answers.flatMap(({ answer }) =>
      answer === null ? [] : [answer]
    ),
    unanswered: answers.flatMap(({ number, answer }) =>
      answer === null ? [number] : []
    ),
  };
}

export async function gatheredEvidence(
  batches: readonly ReplayBatch[],
  { fidelity, clock, longestMs }: EvidenceBounds
): Promise<GatheredEvidence> {
  const deadline = clock.now() + longestMs;
  const evidence: ReplayEvidence[] = [];
  const unanswered: number[] = [];
  const verdicts: CorpusVerdict[] = [];
  for (const batch of batches) {
    if (clock.now() >= deadline) {
      unanswered.push(...batch.findings.map(({ issue }) => issue.number));
      continue;
    }
    const gathered = await evidenceOf(batch, fidelity);
    evidence.push(...gathered.evidence);
    unanswered.push(...gathered.unanswered);
    verdicts.push(...gathered.verdicts);
  }
  return { evidence, unanswered, verdicts };
}

import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { ReplayEvidence } from '@product/exploratory-findings-server/resolution-plan';
import { needsReplay } from '@product/exploratory-findings-server/resolution-plan';
import type { TrackedFinding } from '@product/exploratory-findings-server/tracked-finding';
import { resolutionOf } from '@product/exploratory-findings-server/tracked-finding';
import type { Replayed } from '@product/scenario-player-harness/replay-request';
import type { Play } from './play-each';
import type { CorpusVerdict } from './regression-corpus';

const ATTEMPTS = 2;
const DETAIL_LIMIT = 900;

export function awaitsEvidence(finding: TrackedFinding): boolean {
  return (
    needsReplay(finding) ||
    (finding.record.replay === null && resolutionOf(finding) === null)
  );
}

export function isKeptBy(
  { issue, record }: TrackedFinding,
  known: Pick<CorpusVerdict, 'issue' | 'fingerprint'>
): boolean {
  return (
    known.issue === issue.number ||
    record.fingerprints.includes(known.fingerprint)
  );
}

export function counterexamplePlays(
  findings: readonly TrackedFinding[],
  fidelity: Fidelity
): readonly Play<TrackedFinding>[] {
  return findings
    .filter(({ record }) => record.replay !== null)
    .flatMap((finding) =>
      Array.from({ length: ATTEMPTS }, (_, attempt) => ({
        key: `issue-${String(finding.issue.number)}-${String(attempt + 1)}`,
        replay: finding.record.replay,
        fidelity,
        invariant: finding.record.invariant,
        subject: finding,
      }))
    );
}

type Result = Pick<ReplayEvidence, 'replay' | 'detail'>;

function saysNothing({ verdict }: Replayed): boolean {
  return verdict === 'unsupported' || verdict === 'inconclusive';
}

function resultOf(replays: readonly Replayed[]): Result | null {
  if (replays.length === 0)
    return { replay: 'incompatible', detail: 'the issue holds no recording' };
  const failed = replays.find(({ verdict }) => verdict === 'fails-as-recorded');
  if (failed !== undefined) return { replay: 'fails', detail: failed.detail };
  if (replays.some(saysNothing)) return null;
  const other = replays.find(({ verdict }) => verdict !== 'passes');
  if (other !== undefined)
    return {
      replay:
        other.verdict === 'fails-differently'
          ? 'fails-differently'
          : 'incompatible',
      detail: other.detail,
    };
  const skipped = Math.max(
    0,
    ...replays.map(({ outcome }) => outcome?.commands.skipped ?? 0)
  );
  return skipped === 0
    ? { replay: 'passes', detail: 'every invariant held' }
    : {
        replay: 'skips-steps',
        detail: `${String(skipped)} recorded steps no longer run`,
      };
}

function casesFor(
  finding: TrackedFinding,
  corpus: readonly CorpusVerdict[]
): ReplayEvidence['cases'] {
  return corpus.flatMap(({ id, status, issue, fingerprint }) =>
    status === 'unsupported' ||
    status === 'inconclusive' ||
    !isKeptBy(finding, { issue, fingerprint })
      ? []
      : [{ id, status, fingerprint }]
  );
}

export function evidenceFor(
  finding: TrackedFinding,
  replays: readonly Replayed[],
  corpus: readonly CorpusVerdict[]
): ReplayEvidence | null {
  const { issue, record } = finding;
  const result = resultOf(replays);
  if (result === null) return null;
  const { replay, detail } = result;
  return {
    number: issue.number,
    replay,
    attempts: Math.max(1, replays.length),
    reproduced: replays.filter(({ verdict }) => verdict === 'fails-as-recorded')
      .length,
    fidelity: record.discovery.fidelity,
    detail: detail.slice(0, DETAIL_LIMIT),
    cases: casesFor(finding, corpus),
  };
}

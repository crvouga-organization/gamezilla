import type { ReplayEvidence } from '@libs/exploratory-findings-server-ts/resolution-plan';
import { needsReplay } from '@libs/exploratory-findings-server-ts/resolution-plan';
import type { TrackedFinding } from '@libs/exploratory-findings-server-ts/tracked-finding';
import { resolutionOf } from '@libs/exploratory-findings-server-ts/tracked-finding';
import type { Replayed } from '@libs/scenario-player-harness-ts/replay-request';
import type { Play } from './play-each';
import type { CorpusVerdict } from './regression-corpus';

export const ATTEMPTS = 2;
const DETAIL_LIMIT = 900;

export function awaitsEvidence(finding: TrackedFinding): boolean {
  return (
    needsReplay(finding) ||
    (finding.record.replay === null && resolutionOf(finding) === null)
  );
}

export function counterexamplePlays(
  findings: readonly TrackedFinding[]
): readonly Play<TrackedFinding>[] {
  return findings
    .filter(({ record }) => record.replay !== null)
    .flatMap((finding) =>
      Array.from({ length: ATTEMPTS }, (_, attempt) => ({
        key: `issue-${String(finding.issue.number)}-${String(attempt + 1)}`,
        replay: finding.record.replay,
        fidelity: null,
        subject: finding,
      }))
    );
}

function resultOf(replays: readonly Replayed[]): {
  readonly replay: ReplayEvidence['replay'];
  readonly detail: string;
} {
  if (replays.length === 0)
    return { replay: 'incompatible', detail: 'the issue holds no recording' };
  const failed = replays.find(({ verdict }) => verdict === 'fails-as-recorded');
  if (failed !== undefined) return { replay: 'fails', detail: failed.detail };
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

export function evidenceFor(
  { issue, record }: TrackedFinding,
  replays: readonly Replayed[],
  corpus: readonly CorpusVerdict[]
): ReplayEvidence {
  const { replay, detail } = resultOf(replays);
  return {
    number: issue.number,
    replay,
    attempts: Math.max(1, replays.length),
    reproduced: replays.filter(({ verdict }) => verdict === 'fails-as-recorded')
      .length,
    fidelity: record.discovery.fidelity,
    detail: detail.slice(0, DETAIL_LIMIT),
    cases: corpus
      .filter(
        ({ issue: known, fingerprint }) =>
          known === issue.number || record.fingerprints.includes(fingerprint)
      )
      .map(({ id, status, fingerprint }) => ({ id, status, fingerprint })),
  };
}

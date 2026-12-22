import { labelFor, labelsIn } from './finding-labels';
import type { FindingRecord } from './finding-record';
import { withRecord } from './finding-status';
import type { IssueChange, TrackedFinding } from './tracked-finding';
import { classificationOf } from './tracked-finding';

export type Moment = {
  readonly sha: string;
  readonly time: string;
  readonly by: string;
};

export type Merge = {
  readonly original: TrackedFinding;
  readonly changes: readonly IssueChange[];
};

function tookOver(
  { issue, record }: TrackedFinding,
  duplicate: FindingRecord
): TrackedFinding {
  const kept: FindingRecord = {
    ...record,
    fingerprints: [
      ...new Set([...record.fingerprints, ...duplicate.fingerprints]),
    ],
    occurrences: record.occurrences + duplicate.occurrences,
  };
  return {
    issue: { ...issue, body: withRecord(issue.body, kept) },
    record: kept,
  };
}

function closedAs(
  record: FindingRecord,
  original: string,
  { sha, time, by }: Moment
): FindingRecord {
  return {
    ...record,
    history: [
      ...record.history,
      {
        at: time,
        finding: 'duplicate',
        by,
        reasons: [`Same defect as ${original}.`],
      },
    ],
    resolution: {
      as: 'duplicate',
      at: time,
      sha,
      evidence: [`Tracked by ${original}.`],
    },
  };
}

export function mergeDuplicate(
  original: TrackedFinding,
  { issue, record }: TrackedFinding,
  moment: Moment
): Merge {
  const name = `#${String(original.issue.number)}`;
  const kept = tookOver(original, record);
  return {
    original: kept,
    changes: [
      {
        number: original.issue.number,
        why: `takes over #${String(issue.number)}`,
        body: kept.issue.body,
      },
      {
        number: issue.number,
        why: `the same defect as ${name}`,
        state: 'closed',
        body: withRecord(issue.body, closedAs(record, name, moment)),
        addLabels: [
          labelFor('finding', 'duplicate'),
          labelFor('resolution', 'duplicate'),
        ],
        removeLabels: [
          ...labelsIn(issue.labels, 'finding'),
          ...labelsIn(issue.labels, 'resolution'),
        ],
        comment: `This is the same defect as ${name}, which now tracks both fingerprints.`,
      },
    ],
  };
}

export function planDuplicates(
  tracked: readonly TrackedFinding[],
  moment: Moment
): readonly IssueChange[] {
  const originals: TrackedFinding[] = [];
  const changes: IssueChange[] = [];
  for (const finding of tracked) {
    if (
      finding.issue.state !== 'open' ||
      classificationOf(finding) === 'duplicate'
    )
      continue;
    const at = originals.findIndex(({ record }) =>
      record.fingerprints.some((id) => finding.record.fingerprints.includes(id))
    );
    const original = originals[at];
    if (original === undefined) {
      originals.push(finding);
      continue;
    }
    const merge = mergeDuplicate(original, finding, moment);
    originals[at] = merge.original;
    changes.push(...merge.changes);
  }
  return changes;
}

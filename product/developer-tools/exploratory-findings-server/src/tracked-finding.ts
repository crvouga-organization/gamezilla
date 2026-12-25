import type { FindingKind } from '@platform/exploratory-testing-shared/classify';
import { FINDING_KINDS } from '@platform/exploratory-testing-shared/classify';
import { LABELS, valueIn } from './finding-labels';
import type { FindingRecord } from './finding-record';
import { readRecord } from './finding-record';
import type { Resolution } from './finding-states';
import { RESOLUTIONS } from './finding-states';

export type TrackedIssue = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly state: 'open' | 'closed';
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly closedAt: string | null;
};

export type TrackedFinding = {
  readonly issue: TrackedIssue;
  readonly record: FindingRecord;
};

export type IssueChange = {
  readonly number: number;
  readonly why: string;
  readonly body?: string;
  readonly addLabels?: readonly string[];
  readonly removeLabels?: readonly string[];
  readonly state?: 'open' | 'closed';
  readonly comment?: string;
};

export type TrackedFindings = {
  readonly findings: readonly TrackedFinding[];
  readonly unreadable: readonly string[];
};

export function trackedFindings(
  issues: readonly TrackedIssue[]
): TrackedFindings {
  const findings: TrackedFinding[] = [];
  const unreadable: string[] = [];
  for (const issue of issues) {
    if (!issue.labels.includes(LABELS.source)) continue;
    try {
      const record = readRecord(issue.body);
      if (record === null)
        unreadable.push(`#${String(issue.number)} has no record`);
      else findings.push({ issue, record });
    } catch (error) {
      unreadable.push(
        `#${String(issue.number)}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return {
    findings: findings.sort((a, b) => a.issue.number - b.issue.number),
    unreadable,
  };
}

export function classificationOf({
  issue,
  record,
}: TrackedFinding): FindingKind {
  return (
    valueIn(issue.labels, 'finding', FINDING_KINDS) ??
    record.history.at(-1)?.finding ??
    'unconfirmed'
  );
}

export function resolutionOf({ issue, record }: TrackedFinding): {
  readonly as: Resolution;
  readonly at: string;
} | null {
  const labelled = valueIn(issue.labels, 'resolution', RESOLUTIONS);
  if (record.resolution !== null)
    return { as: labelled ?? record.resolution.as, at: record.resolution.at };
  return labelled === null
    ? null
    : { as: labelled, at: issue.closedAt ?? issue.createdAt };
}

const SETTLED: readonly Resolution[] = [
  'expected-behavior',
  'false-positive',
  'duplicate',
];

export function alreadyTracked(
  tracked: readonly TrackedFinding[]
): readonly string[] {
  return [
    ...new Set(
      tracked
        .filter((finding) => {
          const resolution = resolutionOf(finding);
          return (
            finding.issue.state === 'open' ||
            (resolution !== null && SETTLED.includes(resolution.as))
          );
        })
        .flatMap(({ record }) => record.fingerprints)
    ),
  ].sort();
}

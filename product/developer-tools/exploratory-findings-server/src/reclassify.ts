import type { FindingKind } from '@platform/exploratory-testing-shared/classify';
import type { Moment } from './duplicate-plan';
import { LABELS, labelFor, labelsIn } from './finding-labels';
import type { ComparedFinding, FindingRecord } from './finding-record';
import { withRecord } from './finding-status';
import type {
  IssueChange,
  TrackedFinding,
  TrackedIssue,
} from './tracked-finding';
import { classificationOf } from './tracked-finding';

export type Reclassification = {
  readonly finding: Exclude<FindingKind, 'duplicate'>;
  readonly reason: string;
  readonly basis: string | null;
  readonly intended: boolean;
};

const UNDECIDED: readonly FindingKind[] = [
  'unconfirmed',
  'fidelity-discrepancy',
];
const REASON_LENGTH = 40;
const NEEDS_BASIS: readonly FindingKind[] = [
  'product-bug',
  'invalid-invariant',
  'false-positive',
];

function reclassificationProblems(
  finding: TrackedFinding,
  { finding: to, reason, basis, intended }: Reclassification
): readonly string[] {
  const from = classificationOf(finding);
  const reproduced = finding.record.attempts.some(
    (attempt) => attempt.reproduced > 0
  );
  return [
    ...(reason.trim().length < REASON_LENGTH
      ? [
          `say what evidence shows it, in at least ${String(REASON_LENGTH)} characters`,
        ]
      : []),
    ...(basis === null && (NEEDS_BASIS.includes(to) || from === 'product-bug')
      ? [
          `name the file that states the intended contract with --basis: ${from} → ${to} depends on it`,
        ]
      : []),
    ...(to === 'unreproducible' && reproduced
      ? ['replays of this finding did fail, so it is not unreproducible']
      : []),
    ...(intended && to !== 'false-positive'
      ? ['--intended only goes with --finding false-positive']
      : []),
  ];
}

function relabelled(
  issue: TrackedIssue,
  kind: FindingKind
): Pick<IssueChange, 'addLabels' | 'removeLabels'> {
  const isBug = kind === 'product-bug';
  return {
    addLabels: [labelFor('finding', kind), ...(isBug ? [LABELS.bug] : [])],
    removeLabels: [
      ...labelsIn(issue.labels, 'finding'),
      ...(isBug ? [] : [LABELS.bug]),
    ],
  };
}

export function withComparison(
  finding: TrackedFinding,
  { at, sha, fidelity, verdict, reason, ...compared }: ComparedFinding,
  by: string
): IssueChange {
  const { issue, record } = finding;
  const { attempts, reproduced, judgement } = compared;
  const verdictOnIt = UNDECIDED.includes(classificationOf(finding))
    ? judgement
    : null;
  const next: FindingRecord = {
    ...record,
    comparison: { at, sha, fidelity, verdict, reason },
    attempts: [
      ...record.attempts,
      ...(attempts === 0
        ? []
        : [{ at, sha, fidelity, attempts, reproduced, by }]),
    ],
    history: [
      ...record.history,
      ...(verdictOnIt === null ? [] : [{ at, by, ...verdictOnIt }]),
    ],
  };
  return {
    number: issue.number,
    why: `compared at ${fidelity}: ${verdict}`,
    body: withRecord(issue.body, next),
    ...(verdictOnIt === null ? {} : relabelled(issue, verdictOnIt.finding)),
  };
}

export function reclassify(
  finding: TrackedFinding,
  change: Reclassification,
  { time, by }: Moment
): IssueChange {
  const problems = reclassificationProblems(finding, change);
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const { issue, record } = finding;
  const reasons = [
    change.reason.trim(),
    ...(change.basis === null ? [] : [`Contract: ${change.basis}`]),
  ];
  const next: FindingRecord = {
    ...record,
    intended: change.intended,
    history: [
      ...record.history,
      { at: time, finding: change.finding, by, reasons },
    ],
  };
  return {
    number: issue.number,
    why: `classified as ${change.finding}`,
    body: withRecord(issue.body, next),
    ...relabelled(issue, change.finding),
  };
}

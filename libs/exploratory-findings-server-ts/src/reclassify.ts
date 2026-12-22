import type { FindingKind } from '@pkgs/exploratory-testing-shared-ts/classify';
import type { Moment } from './duplicate-plan';
import { LABELS, labelFor, labelsIn } from './finding-labels';
import type { FindingRecord } from './finding-record';
import { withRecord } from './finding-status';
import type { IssueChange, TrackedFinding } from './tracked-finding';
import { classificationOf } from './tracked-finding';

export type Reclassification = {
  readonly finding: Exclude<FindingKind, 'duplicate'>;
  readonly reason: string;
  readonly basis: string | null;
  readonly intended: boolean;
};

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
  const isBug = change.finding === 'product-bug';
  return {
    number: issue.number,
    why: `classified as ${change.finding}`,
    body: withRecord(issue.body, next),
    addLabels: [
      labelFor('finding', change.finding),
      ...(isBug ? [LABELS.bug] : []),
    ],
    removeLabels: [
      ...labelsIn(issue.labels, 'finding'),
      ...(isBug ? [] : [LABELS.bug]),
    ],
  };
}

import type {
  FindingsEffectiveness,
  Hours,
} from '@libs/exploratory-findings-server-ts/effectiveness';
import {
  LABELS,
  labelFor,
} from '@libs/exploratory-findings-server-ts/finding-labels';
import type { ExplorationHistory } from '@libs/exploratory-testing-harness-ts/exploration-history';
import { comparisonLine } from '@libs/exploratory-testing-harness-ts/fidelity-comparisons';
import type { Period } from '@libs/exploratory-testing-harness-ts/generation';
import {
  count,
  perHour,
  table,
} from '@libs/exploratory-testing-harness-ts/generation-summary';

const DAYS_SHOWN = 7;
const HOUR_MS = 3_600_000;

const PRODUCT_BUG = labelFor('finding', 'product-bug');
const LABEL_QUERIES: Readonly<Record<string, readonly string[]>> = {
  'All exploratory findings': [],
  'Confirmed product bugs': [PRODUCT_BUG],
  'Product bugs fixed and verified on main': [
    PRODUCT_BUG,
    labelFor('resolution', 'fixed'),
  ],
  'Never classified': [labelFor('finding', 'unconfirmed')],
  'False positives': [labelFor('finding', 'false-positive')],
  'Found by comparing with a real stack': [
    labelFor('exploratory', 'cross-fidelity'),
  ],
  'Came back after a fix': [LABELS.returned],
};

function query(labels: readonly string[]): string {
  return [
    'is:issue',
    ...[LABELS.source, ...labels].map((label) => `label:"${label}"`),
    `-label:"${LABELS.selfTest}"`,
  ].join(' ');
}

function percent(share: number | null): string {
  return share === null
    ? 'not known yet'
    : `${String(Math.round(share * 100))}%`;
}

function span(hours: Hours): string {
  return hours === null
    ? 'not known yet'
    : `${hours.median.toFixed(1)} h (worst ${hours.worst.toFixed(1)} h, ${String(hours.count)} findings)`;
}

function volumeRows(periods: readonly Period[]): readonly string[][] {
  return periods.map(({ period, generations, volume }) => [
    period,
    count(generations),
    (volume.laneMs / HOUR_MS).toFixed(1),
    count(volume.scenarios),
    count(volume.commands),
    count(volume.invariantChecks),
    count(volume.schedules),
    count(volume.novel),
    perHour(volume.commands, volume.laneMs),
  ]);
}

function volumes(history: ExplorationHistory | null): readonly string[] {
  if (history === null) return ['No exploration is recorded yet.'];
  return table(
    [
      'Period',
      'Generations',
      'Lane-hours',
      'Scenarios',
      'Commands',
      'Invariant checks',
      'Schedules',
      'New behaviours',
      'Commands per lane-hour',
    ],
    volumeRows([...history.months, ...history.days.slice(-DAYS_SHOWN)])
  );
}

function compared(history: ExplorationHistory | null): string {
  const totals: Record<string, number> = {};
  for (const { comparisons } of history?.recent ?? [])
    for (const [verdict, amount] of Object.entries(comparisons))
      totals[verdict] = (totals[verdict] ?? 0) + amount;
  return comparisonLine(totals);
}

function findingLines(measured: FindingsEffectiveness): readonly string[] {
  const { productBugs, remediation, signal, byClassification } = measured;
  const kinds = Object.entries(byClassification)
    .filter(([, amount]) => amount > 0)
    .map(([kind, amount]) => `${String(amount)} ${kind}`);
  return [
    `- Unique findings: ${String(measured.unique)} (${kinds.join(', ') || 'none'})`,
    `- Confirmed product bugs: ${String(productBugs.confirmed)}; fixed and verified on main: ${String(productBugs.verifiedFixed)}; open: ${String(productBugs.open)}; closed but not verified: ${String(productBugs.closedUnverified)}`,
    `- Waiting for a classification, and in none of the rates below: ${String(signal.pending)}`,
    `- Judged findings that were product bugs: ${percent(signal.productBugPrecision)}; worth acting on: ${percent(signal.actionableRate)}; false: ${percent(signal.falsePositiveRate)}`,
    `- Findings that replays reproduced: ${percent(signal.reproductionRate)}`,
    `- From discovery to issue: ${span(remediation.hoursToIssue)}`,
    `- From discovery to classification: ${span(remediation.hoursToClassification)}`,
    `- From discovery to merged fix: ${span(remediation.hoursToMergedFix)}`,
    `- From merged fix to verified on main: ${span(remediation.hoursFromFixToVerified)}`,
    `- Closed too early and reopened: ${String(remediation.reopened)}; came back after a fix: ${String(remediation.returned)}`,
  ];
}

export function effectivenessReport(
  repository: string,
  measured: FindingsEffectiveness,
  history: ExplorationHistory | null
): string {
  return [
    '### What Exploratory Testing achieves',
    '',
    ...findingLines(measured),
    compared(history),
    '',
    ...volumes(history),
    '',
    ...Object.entries(LABEL_QUERIES).map(
      ([name, labels]) =>
        `- [${name}](https://github.com/${repository}/issues?q=${encodeURIComponent(query(labels))}): \`${query(labels)}\``
    ),
    '',
  ].join('\n');
}

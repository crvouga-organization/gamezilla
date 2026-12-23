import {
  count,
  table,
} from '@libs/exploratory-testing-harness-ts/generation-summary';
import type {
  DetectionOutcome,
  DetectionReport,
  DetectionTotal,
  MutantResult,
} from './detection-report';
import { DETECTION_OUTCOMES } from './detection-report';

const SECOND_MS = 1_000;
const DETAIL_SHOWN = 200;
const ELSEWHERE = new Set<DetectionOutcome>([
  'found',
  'refused at start',
  'unfinished',
]);

function measuredIn({ mutants, outcomes }: DetectionTotal): number {
  return mutants - outcomes.unfinished - outcomes['refused at start'];
}

function rate(total: DetectionTotal): string {
  const measured = measuredIn(total);
  return measured === 0
    ? 'none measured'
    : `${String(Math.round((100 * total.outcomes.found) / measured))}%`;
}

function totals(
  head: string,
  rows: readonly DetectionTotal[]
): readonly string[] {
  return table(
    [head, 'Mutants', ...DETECTION_OUTCOMES, 'Rate'],
    rows.map((row) => [
      row.name,
      count(row.mutants),
      ...DETECTION_OUTCOMES.map((outcome) => count(row.outcomes[outcome])),
      rate(row),
    ])
  );
}

function middle(values: readonly number[]): number {
  return (
    values.toSorted((left, right) => left - right)[
      Math.floor(values.length / 2)
    ] ?? 0
  );
}

function effort(results: readonly MutantResult[]): readonly string[] {
  const found = results.filter(({ outcome }) => outcome === 'found');
  if (found.length === 0) return [];
  const scenarios = found.map((result) => result.scenarios);
  const ms = found.map((result) => result.ms);
  const seconds = (value: number): string => (value / SECOND_MS).toFixed(1);
  return [
    `Until the first sight of a defect: ${count(middle(scenarios))} scenarios and ${seconds(middle(ms))} s in the middle, ${count(Math.max(...scenarios))} scenarios and ${seconds(Math.max(...ms))} s at most.`,
    '',
  ];
}

function shownDetail({ detail }: MutantResult): string {
  return detail.replaceAll('\n', ' ').slice(0, DETAIL_SHOWN);
}

function missed(results: readonly MutantResult[]): readonly string[] {
  const lines = results
    .filter(({ outcome }) => !ELSEWHERE.has(outcome))
    .map((result) => {
      const { id, outcome, kind, breaks, explored, detail } = result;
      const places = Object.entries(explored).map(
        ([target, scenarios]) => `${target} ${count(scenarios)}`
      );
      const why = detail === '' ? '' : `; ${shownDetail(result)}`;
      return `- \`${id}\` ${outcome} (${kind}). Breaks ${breaks}. Scenarios: ${places.join(', ') || 'none'}${why}`;
    });
  return lines.length === 0 ? [] : ['### Not found', '', ...lines, ''];
}

function refused(results: readonly MutantResult[]): readonly string[] {
  const lines = results.flatMap((result) =>
    result.outcome === 'refused at start'
      ? [`- \`${result.id}\`: ${shownDetail(result)}`]
      : []
  );
  return lines.length === 0
    ? []
    : [
        '### Refused by the product before the first scenario (not part of the rate)',
        '',
        ...lines,
        '',
      ];
}

function failingAnyway(results: readonly MutantResult[]): readonly string[] {
  const met = Map.groupBy(
    results.flatMap(({ uneditedFailures }) => uneditedFailures),
    ({ fingerprint }) => fingerprint
  );
  const lines = [...met.values()].flatMap(([one, ...more]) =>
    one === undefined
      ? []
      : [
          `- ${one.target}: ${one.invariant ?? one.failure}: ${one.message.replaceAll('\n', ' ').slice(0, DETAIL_SHOWN)} (in the way of ${count(more.length + 1)} planted defects)`,
        ]
  );
  return lines.length === 0
    ? []
    : ['### Fails without any planted defect too', '', ...lines, ''];
}

function leftOut({
  results,
  others,
  uncovered,
  problems,
}: DetectionReport): readonly string[] {
  const lines = [
    ...results.flatMap(({ id, outcome, detail }) =>
      outcome === 'unfinished' ? [`- \`${id}\`: ${detail}`] : []
    ),
    ...(others.length === 0
      ? []
      : [`- ${count(others.length)} planted defects belong to other shards`]),
    ...Object.entries(uncovered).map(
      ([file, ids]) =>
        `- ${file}: no target covers it (${count(ids.length)} mutants)`
    ),
    ...problems.map((problem) => `- ${problem}`),
  ];
  return lines.length === 0 ? [] : ['### Not measured', '', ...lines, ''];
}

export function detectionSummary(report: DetectionReport): string {
  const { all, kinds, packages, results } = report;
  return [
    `### Planted defects found: ${count(all.outcomes.found)} of ${count(measuredIn(all))} (${rate(all)})`,
    '',
    ...effort(results),
    ...totals('Kind of defect', kinds),
    '',
    ...totals('Package', packages),
    '',
    ...failingAnyway(results),
    ...missed(results),
    ...refused(results),
    ...leftOut(report),
  ].join('\n');
}

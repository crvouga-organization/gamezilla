import type {
  LaneReport,
  ShardReport,
  TargetReport,
} from './exploration-report';
import { comparisonLine } from './fidelity-comparisons';
import type { Generation } from './generation';
import { COVERAGE_KINDS } from './generation';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export function count(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export function perHour(value: number, ms: number): string {
  return ms <= 0 ? '0' : count((value * HOUR_MS) / ms);
}

export function perSecond(value: number, ms: number): string {
  return ms <= 0 ? '0' : count((value * 1_000) / ms);
}

function laneTime(ms: number): string {
  return ms < HOUR_MS
    ? `${count(ms / MINUTE_MS)} lane-minutes`
    : `${(ms / HOUR_MS).toFixed(1)} lane-hours`;
}

export function table(
  heads: readonly string[],
  rows: readonly (readonly string[])[]
): readonly string[] {
  return [
    `| ${heads.join(' | ')} |`,
    `| ${heads.map((_, at) => (at === 0 ? '---' : '---:')).join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ];
}

type TargetTotals = Pick<
  TargetReport,
  'scenarios' | 'applied' | 'skipped' | 'idle' | 'determinismAudits'
>;

function targetRows(lanes: readonly LaneReport[]): readonly string[][] {
  const totals = new Map<string, TargetTotals>();
  for (const [target, report] of lanes.flatMap(({ targets }) =>
    Object.entries(targets)
  )) {
    const known = totals.get(target);
    totals.set(target, {
      scenarios: (known?.scenarios ?? 0) + report.scenarios,
      applied: (known?.applied ?? 0) + report.applied,
      skipped: (known?.skipped ?? 0) + report.skipped,
      idle: (known?.idle ?? 0) + report.idle,
      determinismAudits:
        (known?.determinismAudits ?? 0) + report.determinismAudits,
    });
  }
  return [...totals]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(
      ([target, { scenarios, applied, skipped, idle, determinismAudits }]) => {
        const proposed = applied + skipped;
        const share = (part: number): string =>
          proposed === 0
            ? '0%'
            : `${String(Math.round((100 * part) / proposed))}%`;
        return [
          `\`${target}\``,
          count(scenarios),
          count(applied),
          share(skipped),
          share(idle),
          count(determinismAudits),
        ];
      }
    );
}

export function reachedLine(coverage: Generation['coverage']): string {
  const parts = Object.entries(COVERAGE_KINDS).flatMap(([kind, name]) => {
    const amount = coverage[kind] ?? 0;
    return amount === 0 ? [] : [`${count(amount)} ${name}`];
  });
  return `- Reached: ${parts.length === 0 ? 'nothing' : parts.join(', ')}`;
}

export function generationSummary(
  generation: Generation,
  shards: readonly ShardReport[]
): string {
  const { volume } = generation;
  const lanes = shards.flatMap((shard) => shard.lanes);
  const ends = Object.entries(generation.lanes)
    .map(([end, amount]) => `${String(amount)} ${end}`)
    .join(', ');
  return [
    `### Exploratory Testing, generation ${String(generation.generation)} (${generation.profile})`,
    '',
    `- Explored ${count(volume.scenarios)} scenarios and ${count(volume.commands)} commands in ${laneTime(volume.laneMs)}: ${perHour(volume.scenarios, volume.laneMs)} scenarios and ${perHour(volume.commands, volume.laneMs)} commands per lane-hour`,
    `- Checked invariants ${count(volume.invariantChecks)} times and searched ${count(volume.schedules)} schedules (${count(volume.independentSchedules)} more were skipped as equivalent)`,
    reachedLine(generation.coverage),
    `- New since the last generation: ${count(volume.novel)} behaviours, ${count(volume.discovered)} failures; ${count(volume.recurrences)} times a known failure came back`,
    `- Replayed ${count(volume.determinismAudits)} scenarios to check that they repeat exactly`,
    ...(Object.keys(generation.comparisons).length === 0
      ? []
      : [comparisonLine(generation.comparisons)]),
    `- Lanes: ${ends}${generation.yielded === 0 ? '' : `; ${String(generation.yielded)} runners stopped early to make room for other work`}`,
    ...generation.problems.map((problem) => `- Problem: ${problem}`),
    '',
    ...table(
      ['Target', 'Scenarios', 'Commands', 'Skipped', 'No effect', 'Audits'],
      targetRows(lanes)
    ),
    '',
  ].join('\n');
}

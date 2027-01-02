#!/usr/bin/env bun
// @io-wall-ok process environment
import { assert } from '@platform/assert-shared/singleton';
import {
  type ActionCounts,
  usageOf,
} from '@product/infra-cost-shared/infra-cost-actions';
import {
  type AssumptionValues,
  scenarioValues,
} from '@product/infra-cost-shared/infra-cost-assumptions';
import {
  METER_CATALOG,
  type MeterId,
  type MonthlyUsage,
  NO_USAGE,
  OBJECT_MEMORY_GB,
  PLANETSCALE_TIERS,
  type PlanetScaleTierId,
} from '@product/infra-cost-shared/infra-cost-model';

export const HARD_BUDGET_CAP_USD = 35;
const HOURS_PER_MONTH = 720;
const BYTES_PER_GB = 1_000_000_000;
const WIRE_BYTES_PER_STATEMENT = 100;
const MESSAGES_PER_BILLED_CALL = 20;
const GITHUB_PRIVATE_LINUX_USD_PER_MIN = 0.006;
const SETUP_AND_TEARDOWN_MINUTES = 30;
const WORST_CASE_SAFETY_MULTIPLIER = 3;
const MAX_SIMULATED_PLAYERS = 1_000;
const MAX_DURATION_MINUTES = 60;

export type LoadTestQuoteInput = {
  readonly players: number;
  readonly durationMinutes: number;
  readonly clusterSize: PlanetScaleTierId;
  readonly budgetCapUsd: number;
};

export type MeterQuoteLine = {
  readonly id: string;
  readonly label: string;
  readonly expectedUnits: number;
  readonly unit: string;
  readonly unitRateUsd: number;
  readonly expectedUsd: number;
  readonly worstCaseUsd: number;
};

export type LoadTestQuote = {
  readonly input: LoadTestQuoteInput;
  readonly expectedTotalUsd: number;
  readonly worstCaseTotalUsd: number;
  readonly runawayMonthBackstopUsd: number;
  readonly withinCap: boolean;
  readonly lines: readonly MeterQuoteLine[];
};

const ALLOWED_TIERS: ReadonlySet<PlanetScaleTierId> =
  new Set<PlanetScaleTierId>(['PS_DEV_AWS_ARM', 'PS_10', 'PS_20']);

function actionsForRun(players: number, hours: number): ActionCounts {
  return {
    signIn: players,
    openUnchanged: players * 2 * hours,
    puzzleFeed: players * 1 * hours,
    puzzle: players * 5 * hours,
    onlineMatch: players * 3 * hours,
    joinFriend: players * 0.25 * hours,
    friendGame: players * 0.5 * hours,
  };
}

function estimateUsage(
  players: number,
  hours: number,
  values: AssumptionValues
): { readonly usage: MonthlyUsage; readonly statements: number } {
  const actions = usageOf(actionsForRun(players, hours), 'now');
  const extraMoves =
    players * 3 * hours * Math.max(0, values.movesPerMatch - 4);
  const requests = actions.requests + actions.roomConnections;
  const calls = actions.roomConnections + actions.roomCalls + actions.notices;
  const messages = actions.roomMessages + actions.looks + extraMoves;
  const rowsWritten = actions.roomRows + extraMoves / 20;
  const awakeMs =
    calls * values.objectMsPerCall + messages * values.objectMsPerMessage;
  const dbStoredGb =
    ((actions.keptForGoodBytes +
      actions.keptSevenDaysBytes +
      actions.keptThirtyDaysBytes +
      actions.keptHundredDaysBytes) *
      values.diskPerValueByte) /
    BYTES_PER_GB;
  return {
    statements: actions.statements,
    usage: {
      ...NO_USAGE,
      workerRequests: requests,
      workerCpuMs: requests * values.cpuMsPerRequest,
      objectRequests: calls + messages / MESSAGES_PER_BILLED_CALL,
      objectGbSeconds: (awakeMs / 1_000) * OBJECT_MEMORY_GB,
      objectRowsRead: rowsWritten * 2,
      objectRowsWritten: rowsWritten,
      objectStoredGb: (players * values.roomBytesPerAccount) / BYTES_PER_GB,
      fileWrites: players * 0.5 * hours,
      fileReads: players * 2 * hours,
      filesStoredGb: (players * values.fileBytesPerSpace) / BYTES_PER_GB,
      databaseStoredGb: dbStoredGb,
      databaseSentGb:
        (actions.sentBytes + actions.statements * WIRE_BYTES_PER_STATEMENT) /
        BYTES_PER_GB,
    },
  };
}

function zeroFreeTierUsd(id: MeterId, used: number): number {
  return used * METER_CATALOG.specs[id].usdPerUnit;
}

function proratedMeter(id: MeterId, used: number, hours: number): number {
  const isStorage =
    id === 'objectStoredGb' ||
    id === 'filesStoredGb' ||
    id === 'databaseStoredGb';
  return isStorage
    ? zeroFreeTierUsd(id, used) * (hours / HOURS_PER_MONTH)
    : zeroFreeTierUsd(id, used);
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function validateQuoteInput(input: LoadTestQuoteInput): void {
  assert.ok(
    Number.isInteger(input.players) &&
      input.players >= 1 &&
      input.players <= MAX_SIMULATED_PLAYERS,
    `players must be an integer between 1 and ${String(MAX_SIMULATED_PLAYERS)}`
  );
  assert.ok(
    input.durationMinutes >= 1 && input.durationMinutes <= MAX_DURATION_MINUTES,
    `durationMinutes must be between 1 and ${String(MAX_DURATION_MINUTES)}`
  );
  assert.ok(
    ALLOWED_TIERS.has(input.clusterSize),
    `clusterSize ${input.clusterSize} is not allowed for M3 load test`
  );
  assert.ok(
    input.budgetCapUsd > 0 && input.budgetCapUsd <= HARD_BUDGET_CAP_USD,
    `budgetCapUsd must be > 0 and <= ${String(HARD_BUDGET_CAP_USD)}`
  );
}

function unitLabel(id: MeterId): string {
  if (id.endsWith('Gb')) return 'GB';
  return id === 'objectGbSeconds' ? 'GB-s' : 'units';
}

const METERED_IDS: readonly MeterId[] = [
  'workerRequests',
  'workerCpuMs',
  'objectRequests',
  'objectGbSeconds',
  'objectRowsRead',
  'objectRowsWritten',
  'objectStoredGb',
  'fileWrites',
  'fileReads',
  'filesStoredGb',
  'databaseStoredGb',
  'databaseSentGb',
];

function buildMeterLines(
  expected: MonthlyUsage,
  high: MonthlyUsage,
  billedHoursExpected: number,
  billedHoursWorst: number
): readonly MeterQuoteLine[] {
  return METERED_IDS.map((id) => {
    const spec = METER_CATALOG.specs[id];
    const expUsd = proratedMeter(id, expected[id], billedHoursExpected);
    const worstUsd =
      proratedMeter(id, high[id], billedHoursWorst) *
      WORST_CASE_SAFETY_MULTIPLIER;
    return {
      id,
      label: spec.name,
      expectedUnits: Math.round(expected[id] * 1_000_000) / 1_000_000,
      unit: unitLabel(id),
      unitRateUsd: spec.usdPerUnit,
      expectedUsd: roundUsd(expUsd),
      worstCaseUsd: roundUsd(worstUsd),
    };
  });
}

export function buildLoadTestQuote(input: LoadTestQuoteInput): LoadTestQuote {
  validateQuoteInput(input);
  const testHours = input.durationMinutes / 60;
  const billedHoursExpected = testHours + SETUP_AND_TEARDOWN_MINUTES / 60;
  const billedHoursWorst = Math.ceil(billedHoursExpected);
  const tier = PLANETSCALE_TIERS[input.clusterSize];
  const psHourlyUsd = tier.monthlyFixedUsd / HOURS_PER_MONTH;
  const expected = estimateUsage(
    input.players,
    testHours,
    scenarioValues('expected')
  );
  const high = estimateUsage(input.players, testHours, scenarioValues('high'));
  const meterLines = buildMeterLines(
    expected.usage,
    high.usage,
    billedHoursExpected,
    billedHoursWorst
  );
  const runnerMinutes = input.durationMinutes + SETUP_AND_TEARDOWN_MINUTES;
  const runnerWorstUsd =
    Math.ceil(runnerMinutes) * GITHUB_PRIVATE_LINUX_USD_PER_MIN;
  const lines: MeterQuoteLine[] = [
    {
      id: 'planetscaleBranch',
      label: `PlanetScale ${input.clusterSize} branch (prorated compute)`,
      expectedUnits: roundUsd(billedHoursExpected),
      unit: 'hr',
      unitRateUsd: roundUsd(psHourlyUsd),
      expectedUsd: roundUsd(billedHoursExpected * psHourlyUsd),
      worstCaseUsd: roundUsd(billedHoursWorst * psHourlyUsd),
    },
    ...meterLines,
    {
      id: 'githubActionsRunner',
      label:
        'GitHub Actions ubuntu-24.04 runner (private-repo rate, $0 if public)',
      expectedUnits: runnerMinutes,
      unit: 'min',
      unitRateUsd: GITHUB_PRIVATE_LINUX_USD_PER_MIN,
      expectedUsd: roundUsd(runnerMinutes * GITHUB_PRIVATE_LINUX_USD_PER_MIN),
      worstCaseUsd: roundUsd(runnerWorstUsd),
    },
  ];
  const expectedTotalUsd = roundUsd(
    lines.reduce((sum, line) => sum + line.expectedUsd, 0)
  );
  const worstCaseTotalUsd = roundUsd(
    lines.reduce((sum, line) => sum + line.worstCaseUsd, 0)
  );
  const runawayMonthBackstopUsd = roundUsd(
    tier.monthlyFixedUsd +
      runnerWorstUsd +
      meterLines.reduce((sum, line) => sum + line.worstCaseUsd, 0)
  );
  return {
    input,
    expectedTotalUsd,
    worstCaseTotalUsd,
    runawayMonthBackstopUsd,
    withinCap:
      worstCaseTotalUsd <= input.budgetCapUsd &&
      runawayMonthBackstopUsd <= input.budgetCapUsd,
    lines,
  };
}

export function formatQuoteMarkdown(quote: LoadTestQuote): string {
  const { input } = quote;
  return [
    `### M3 Option (b) itemized cost quote (${String(input.players)} players × ${String(input.durationMinutes)} min, ${input.clusterSize})`,
    '',
    'Zero free-tier assumptions: every meter is billed from unit 1 at published overage rates.',
    '',
    '| Meter | Expected units | Rate (USD/unit) | Expected USD | Worst-case USD |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...quote.lines.map(
      (line) =>
        `| ${line.label} | ${String(line.expectedUnits)} ${line.unit} | ${line.unitRateUsd.toExponential(2)} | $${line.expectedUsd.toFixed(6)} | $${line.worstCaseUsd.toFixed(6)} |`
    ),
    '',
    `- **Expected incremental total:** $${quote.expectedTotalUsd.toFixed(4)}`,
    `- **Worst-case ceiling (2h billed PS branch, \`high\` assumptions × ${String(WORST_CASE_SAFETY_MULTIPLIER)}, private-repo runner rate):** $${quote.worstCaseTotalUsd.toFixed(4)}`,
    `- **Runaway 30-day branch backstop (if teardown failed completely):** $${quote.runawayMonthBackstopUsd.toFixed(4)}`,
    `- **Budget cap:** $${input.budgetCapUsd.toFixed(2)} — **${quote.withinCap ? 'PASS' : 'EXCEEDS CAP'}**`,
    '',
  ].join('\n');
}

function parseTier(raw: string): PlanetScaleTierId {
  if (raw === 'PS_DEV_AWS_ARM' || raw === 'PS_10' || raw === 'PS_20')
    return raw;
  throw new Error(`unsupported cluster_size "${raw}"`);
}

function main(): void {
  const players = Number(process.env['M3_SIMULATED_PLAYERS'] ?? '50');
  const durationMinutes = Number(process.env['M3_DURATION_MINUTES'] ?? '60');
  const clusterSize = parseTier(process.env['M3_CLUSTER_SIZE'] ?? 'PS_20');
  const budgetCapUsd = Number(
    process.env['M3_BUDGET_CAP_USD'] ?? String(HARD_BUDGET_CAP_USD)
  );
  const quote = buildLoadTestQuote({
    players,
    durationMinutes,
    clusterSize,
    budgetCapUsd,
  });
  process.stdout.write(formatQuoteMarkdown(quote));
  if (process.argv.includes('--json'))
    process.stdout.write(`\n${JSON.stringify(quote, null, 2)}\n`);
  if (!quote.withinCap) {
    process.stderr.write(
      `m3-load-test-quote: worst-case cost $${quote.worstCaseTotalUsd.toFixed(4)} (or runaway backstop $${quote.runawayMonthBackstopUsd.toFixed(4)}) exceeds cap $${budgetCapUsd.toFixed(2)}\n`
    );
    process.exit(1);
  }
}

if (import.meta.main) main();

import { isRecord } from '@libs/tools-harness-ts/json-narrow';
import type { CoverageSummary, PackageCoverage } from './report';

type Metric = 'lines' | 'functions' | 'branches';

export type CoverageThreshold = {
  readonly metric: Metric;
  readonly minimum: number;
};

export const THRESHOLD_ENV: ReadonlyMap<Metric, string> = new Map<
  Metric,
  string
>([
  ['lines', 'VERIFY_MIN_LINE_COVERAGE'],
  ['functions', 'VERIFY_MIN_FUNCTION_COVERAGE'],
  ['branches', 'VERIFY_MIN_BRANCH_COVERAGE'],
]);

function parseMinimum(raw: string, source: string): number {
  const value = Number(raw);
  if (
    raw.trim() === '' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    throw new Error(
      `[coverage] ${source} must be a percentage from 0 to 100, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

export function coverageThresholds(
  flags: ReadonlyMap<string, string>,
  env: Readonly<Record<string, string | undefined>>
): CoverageThreshold[] {
  const thresholds: CoverageThreshold[] = [];
  for (const [metric, key] of THRESHOLD_ENV) {
    const flag = `--min-${metric}`;
    const cli = flags.get(flag);
    const raw = cli ?? env[key];
    if (raw === undefined) continue;
    thresholds.push({
      metric,
      minimum: parseMinimum(raw, cli === undefined ? key : flag),
    });
  }
  return thresholds;
}

export function coverageFailures(
  totals: PackageCoverage,
  thresholds: readonly CoverageThreshold[]
): string[] {
  const failures: string[] = [];
  for (const { metric, minimum } of thresholds) {
    const found = totals[`${metric}Found`];
    const actual = found === 0 ? 0 : (totals[`${metric}Hit`] * 100) / found;
    if (actual >= minimum) continue;
    const measured = found === 0 ? ' (no coverage data)' : '';
    const name = metric === 'branches' ? 'branch' : metric.slice(0, -1);
    failures.push(
      `[coverage] ${name} coverage is ${String(actual)}%${measured}, below required ${String(minimum)}%`
    );
  }
  return failures;
}

type Baseline = readonly [
  linesHit: number,
  linesFound: number,
  functionsHit: number,
  functionsFound: number,
  filesReached: number,
  filesTotal: number,
];

const baselines = new Map<string, Baseline>([
  ['@libs/account-privacy-server-ts', [203, 246, 20, 26, 2, 5]],
  ['@libs/auth-server-ts', [538, 571, 66, 72, 8, 9]],
  ['@libs/auth-shared-ts', [1508, 1570, 152, 160, 29, 52]],
  ['@libs/battleship-shared-ts', [1116, 1219, 166, 175, 15, 16]],
  ['@libs/billing-server-ts', [2143, 2308, 207, 225, 32, 32]],
  ['@libs/billing-shared-ts', [1096, 1099, 102, 107, 22, 27]],
  ['@libs/chess-puzzle-shared-ts', [776, 842, 72, 77, 13, 14]],
  ['@libs/chess-rules-shared-ts', [384, 386, 45, 45, 7, 8]],
  ['@libs/connect-four-shared-ts', [1535, 1560, 155, 157, 17, 17]],
  ['@libs/friends-shared-ts', [276, 292, 19, 26, 4, 38]],
  ['@libs/game-catalog-shared-ts', [4, 4, 1, 1, 1, 2]],
  ['@libs/game-matchmaking-shared-ts', [3552, 4025, 331, 372, 54, 60]],
  ['@libs/game-puzzle-shared-ts', [6230, 7617, 558, 698, 102, 109]],
  ['@libs/game-session-server-ts', [541, 727, 62, 76, 10, 10]],
  ['@libs/game-session-shared-ts', [5799, 6302, 586, 616, 62, 64]],
  ['@libs/game-simulation-shared-ts', [1325, 1382, 166, 176, 18, 19]],
  ['@libs/games-shared-ts', [43, 43, 2, 2, 2, 4]],
  ['@libs/hearts-shared-ts', [1847, 1926, 289, 308, 15, 15]],
  ['@libs/light-cycles-shared-ts', [2335, 2449, 277, 291, 20, 20]],
  ['@libs/moderation-shared-ts', [268, 305, 38, 46, 9, 9]],
  ['@libs/numberlink-shared-ts', [2696, 2784, 326, 335, 24, 25]],
  ['@libs/observability-shared-ts', [90, 96, 9, 10, 2, 4]],
  ['@libs/permissions-shared-ts', [1896, 2020, 137, 159, 27, 38]],
  ['@libs/pong-shared-ts', [2334, 2449, 181, 190, 18, 18]],
  ['@libs/quoridor-shared-ts', [690, 731, 95, 104, 9, 9]],
  ['@libs/room-app-shared-ts', [101, 111, 18, 19, 2, 4]],
  ['@libs/sokoban-mechanics-shared-ts', [408, 420, 41, 43, 4, 4]],
  ['@libs/sokoban-shared-ts', [2706, 2789, 300, 305, 18, 19]],
  ['@libs/word-tiles-shared-ts', [2488, 2719, 322, 341, 25, 25]],
  ['@pkgs/assert-root-shared-ts', [421, 438, 56, 63, 10, 12]],
  ['@pkgs/auth-inhouse-server-ts', [1625, 2217, 181, 243, 30, 31]],
  ['@pkgs/auth-inhouse-shared-ts', [387, 456, 36, 48, 10, 10]],
  ['@pkgs/billing-paddle-shared-ts', [1125, 1175, 130, 134, 14, 17]],
  ['@pkgs/billing-root-shared-ts', [915, 918, 113, 113, 7, 13]],
  ['@pkgs/billing-stripe-shared-ts', [466, 479, 37, 39, 4, 6]],
  ['@pkgs/chess-rules-shared-ts', [842, 854, 118, 119, 10, 10]],
  ['@pkgs/clock-shared-ts', [103, 116, 30, 33, 2, 4]],
  ['@pkgs/database-url-policy-shared-ts', [70, 79, 10, 10, 1, 1]],
  ['@pkgs/db-indexes-postgres-shared-ts', [606, 617, 65, 65, 6, 6]],
  ['@pkgs/db-indexes-root-shared-ts', [2014, 2171, 211, 216, 15, 16]],
  ['@pkgs/db-migrate-shared-ts', [8, 8, 2, 2, 1, 2]],
  ['@pkgs/db-schema-postgres-shared-ts', [507, 518, 65, 73, 6, 6]],
  ['@pkgs/db-schema-root-shared-ts', [2879, 3144, 282, 300, 23, 25]],
  ['@pkgs/db-schema-sqlite-shared-ts', [225, 254, 34, 35, 4, 5]],
  ['@pkgs/glicko2-shared-ts', [124, 125, 11, 11, 1, 1]],
  ['@pkgs/kv-root-shared-ts', [124, 147, 27, 33, 4, 8]],
  ['@pkgs/message-shared-ts', [181, 182, 22, 22, 2, 2]],
  ['@pkgs/openslo-shared-ts', [1373, 1604, 162, 173, 16, 18]],
  ['@pkgs/permissions-shared-ts', [889, 928, 105, 107, 13, 13]],
  ['@pkgs/room-adapter-memory-shared-ts', [230, 260, 32, 38, 3, 3]],
  ['@pkgs/room-adapter-web-shared-ts', [322, 413, 52, 70, 5, 5]],
  ['@pkgs/room-root-shared-ts', [816, 865, 106, 114, 19, 25]],
  ['@pkgs/secure-storage-root-shared-ts', [174, 174, 37, 37, 3, 4]],
  ['@pkgs/sql-client-postgres-shared-ts', [937, 947, 156, 158, 13, 14]],
  ['@pkgs/sql-client-root-shared-ts', [1363, 1375, 269, 281, 20, 20]],
  ['@pkgs/sql-root-shared-ts', [465, 476, 39, 43, 4, 7]],
  ['@pkgs/sync-engine-results-shared-ts', [548, 548, 68, 68, 12, 13]],
  ['@pkgs/sync-engine-shared-ts', [2552, 2909, 278, 335, 35, 45]],
  ['@pkgs/turn-game-shared-ts', [582, 643, 89, 97, 7, 12]],
  ['@pkgs/ui-quality-shared-ts', [796, 841, 97, 99, 8, 11]],
]);

export function criticalPackage(name: string): boolean {
  return baselines.has(name);
}

function ratioFailure(
  hit: number,
  found: number,
  base: readonly [number, number]
): boolean {
  return (
    !Number.isSafeInteger(hit) ||
    !Number.isSafeInteger(found) ||
    found <= 0 ||
    hit > found ||
    BigInt(hit) * BigInt(base[1]) < BigInt(base[0]) * BigInt(found)
  );
}

export function criticalCoverageFailures(
  packages: readonly PackageCoverage[]
): string[] {
  const errors: string[] = [];
  for (const [name, [lh, lf, fh, ff, reached, total]] of baselines) {
    const matches = packages.filter((item) => item.name === name);
    const result = matches[0];
    if (!result || matches.length !== 1) {
      errors.push(`${name}: expected one coverage result`);
      continue;
    }
    const metrics = [
      ['lines', result.linesHit, result.linesFound, lh, lf],
      ['functions', result.functionsHit, result.functionsFound, fh, ff],
      ['files', result.filesReached, result.filesTotal, reached, total],
    ] as const;
    for (const [metric, hit, found, minimum, denominator] of metrics) {
      if (ratioFailure(hit, found, [minimum, denominator]))
        errors.push(
          `${name}: invalid or regressed ${metric} ${hit}/${found}, floor ${minimum}/${denominator}`
        );
    }
  }
  return errors;
}

const executionFloors = new Map<
  string,
  readonly [number, number, number, number]
>([
  ['@libs/account-privacy-server-ts', [75, 134, 47, 81]],
  ['@libs/auth-server-ts', [164, 195, 83, 116]],
  ['@libs/auth-shared-ts', [600, 789, 437, 605]],
  ['@libs/battleship-shared-ts', [673, 765, 511, 613]],
  ['@libs/billing-server-ts', [758, 862, 419, 537]],
  ['@libs/billing-shared-ts', [344, 365, 169, 191]],
  ['@libs/chess-puzzle-shared-ts', [289, 331, 236, 286]],
  ['@libs/chess-rules-shared-ts', [241, 254, 223, 240]],
  ['@libs/connect-four-shared-ts', [926, 976, 638, 725]],
  ['@libs/friends-shared-ts', [109, 484, 48, 233]],
  ['@libs/game-catalog-shared-ts', [2, 4, 1, 2]],
  ['@libs/game-matchmaking-shared-ts', [1129, 1350, 720, 994]],
  ['@libs/game-puzzle-shared-ts', [1988, 2628, 1321, 1964]],
  ['@libs/game-session-server-ts', [186, 268, 100, 182]],
  ['@libs/game-session-shared-ts', [2191, 2505, 1779, 2228]],
  ['@libs/game-simulation-shared-ts', [803, 863, 464, 536]],
  ['@libs/games-shared-ts', [9, 44, 6, 12]],
  ['@libs/hearts-shared-ts', [1114, 1219, 899, 1061]],
  ['@libs/light-cycles-shared-ts', [1189, 1300, 1012, 1157]],
  ['@libs/moderation-shared-ts', [89, 101, 23, 34]],
  ['@libs/numberlink-shared-ts', [1345, 1495, 915, 1101]],
  ['@libs/observability-shared-ts', [30, 33, 16, 21]],
  ['@libs/permissions-shared-ts', [485, 727, 293, 479]],
  ['@libs/pong-shared-ts', [861, 916, 867, 996]],
  ['@libs/quoridor-shared-ts', [371, 408, 306, 343]],
  ['@libs/room-app-shared-ts', [49, 67, 17, 24]],
  ['@libs/sokoban-mechanics-shared-ts', [218, 228, 155, 173]],
  ['@libs/sokoban-shared-ts', [1566, 1705, 1033, 1191]],
  ['@libs/word-tiles-shared-ts', [1198, 1405, 819, 1040]],
  ['@pkgs/assert-root-shared-ts', [221, 243, 180, 200]],
  ['@pkgs/auth-inhouse-server-ts', [631, 970, 350, 628]],
  ['@pkgs/auth-inhouse-shared-ts', [150, 208, 74, 115]],
  ['@pkgs/billing-paddle-shared-ts', [472, 543, 413, 492]],
  ['@pkgs/billing-root-shared-ts', [396, 412, 130, 137]],
  ['@pkgs/billing-stripe-shared-ts', [182, 218, 146, 184]],
  ['@pkgs/chess-rules-shared-ts', [543, 571, 428, 497]],
  ['@pkgs/clock-shared-ts', [74, 95, 30, 47]],
  ['@pkgs/database-url-policy-shared-ts', [27, 31, 17, 25]],
  ['@pkgs/db-indexes-postgres-shared-ts', [291, 301, 199, 222]],
  ['@pkgs/db-indexes-root-shared-ts', [1148, 1279, 564, 679]],
  ['@pkgs/db-migrate-shared-ts', [5, 5, 0, 0]],
  ['@pkgs/db-schema-postgres-shared-ts', [257, 274, 154, 170]],
  ['@pkgs/db-schema-root-shared-ts', [1353, 1536, 655, 839]],
  ['@pkgs/db-schema-sqlite-shared-ts', [119, 143, 53, 68]],
  ['@pkgs/glicko2-shared-ts', [69, 72, 20, 22]],
  ['@pkgs/kv-root-shared-ts', [73, 111, 10, 25]],
  ['@pkgs/message-shared-ts', [93, 94, 38, 39]],
  ['@pkgs/openslo-shared-ts', [695, 909, 459, 694]],
  ['@pkgs/permissions-shared-ts', [482, 513, 353, 401]],
  ['@pkgs/room-adapter-memory-shared-ts', [138, 147, 55, 68]],
  ['@pkgs/room-adapter-web-shared-ts', [197, 280, 105, 155]],
  ['@pkgs/room-root-shared-ts', [457, 510, 267, 317]],
  ['@pkgs/secure-storage-root-shared-ts', [116, 116, 49, 55]],
  ['@pkgs/sql-client-postgres-shared-ts', [566, 585, 305, 332]],
  ['@pkgs/sql-client-root-shared-ts', [740, 762, 257, 280]],
  ['@pkgs/sql-root-shared-ts', [182, 219, 31, 41]],
  ['@pkgs/sync-engine-results-shared-ts', [266, 266, 198, 203]],
  ['@pkgs/sync-engine-shared-ts', [1446, 1965, 813, 1200]],
  ['@pkgs/turn-game-shared-ts', [272, 365, 208, 257]],
  ['@pkgs/ui-quality-shared-ts', [412, 574, 214, 338]],
]);

type Counts = readonly [number, number];
function unchanged(counts: Counts, misses: readonly string[]): boolean {
  return counts[1] === 0 && counts[0] === 0 && misses.length === 0;
}

function branchRegression(pair: Counts, hit: number, total: number): boolean {
  if (total !== 0) return ratioFailure(...pair, [hit, total]);
  return (pair[0] !== 0 || pair[1] !== 0) && ratioFailure(...pair, [1, 1]);
}

export function executionFailures(
  results: Readonly<
    Record<
      string,
      {
        statements: Counts;
        branches: Counts;
        changed: Counts;
        misses: readonly string[];
      }
    >
  >
): string[] {
  const errors: string[] = [];
  for (const name of baselines.keys()) {
    const floor = executionFloors.get(name);
    const item = results[name];
    if (!floor || !item) {
      errors.push('No execution baseline or results for ' + name);
      continue;
    }
    const [s, t, b, n] = floor;
    if (ratioFailure(...item.statements, [s, t]))
      errors.push('Statement regression in ' + name);
    if (branchRegression(item.branches, b, n))
      errors.push('Branch regression in ' + name);
    if (unchanged(item.changed, item.misses)) continue;
    if (
      ratioFailure(...item.changed, [95, 100]) ||
      item.changed[1] - item.changed[0] !== item.misses.length
    )
      errors.push(
        'Changed statement coverage below 95% in ' +
          name +
          ' ' +
          item.misses.join(' ')
      );
  }
  return errors;
}

export function branchSummary(
  summary: CoverageSummary,
  execution: Readonly<Record<string, { branches: Counts }>> | undefined
): CoverageSummary {
  if (!execution) return summary;
  const packages = summary.packages.map((pkg) => {
    const pair = execution[pkg.name]?.branches;
    if (!pair) throw new Error('Missing branch coverage for ' + pkg.name);
    return { ...pkg, branchesHit: pair[0], branchesFound: pair[1] };
  });
  const byTier = (row: PackageCoverage) => {
    const included = packages.filter(
      (pkg) => row.tier === 'all' || row.tier === pkg.tier
    );
    return {
      ...row,
      branchesHit: included.reduce((n, item) => n + item.branchesHit, 0),
      branchesFound: included.reduce((n, item) => n + item.branchesFound, 0),
    };
  };
  return {
    packages,
    tiers: summary.tiers.map(byTier),
    totals: byTier(summary.totals),
  };
}

const heartsCase = 'libs/hearts-shared-ts/tests/mutation.test.ts';
export const mandatoryCases = [
  [
    'libs/game-puzzle-shared-ts/tests/mutation.test.ts',
    'puzzle outcome, rating and rollback invariants detect every scripted mutation',
  ],
  [
    'libs/chess-rules-shared-ts/tests/mutation.test.ts',
    'chess setup, replay and adjudication reject every scripted mutation',
  ],
  [
    'libs/quoridor-shared-ts/tests/mutation.test.ts',
    'Quoridor walls, jumps and replay detect every scripted mutation',
  ],
  [
    'libs/quoridor-shared-ts/tests/mutation.test.ts',
    'wall placement alone cannot certify pawn jumps',
  ],
  [
    'libs/battleship-shared-ts/tests/mutation.test.ts',
    'Battleship privacy and move validation detect every scripted mutation',
  ],
  [
    'libs/battleship-shared-ts/tests/mutation.test.ts',
    'opening move validation alone cannot certify hidden fleet privacy',
  ],
  [heartsCase, 'Hearts scoring detects every scripted mutation'],
  [
    heartsCase,
    'opening move validation alone cannot certify the queen penalty',
  ],
  [
    'pkgs/db-indexes-root-shared-ts/tests/mutation.test.ts',
    'index retirement protects live data under every scripted mutation',
  ],
  [
    'libs/permissions-shared-ts/tests/mutation.test.ts',
    'authorization boundaries detect every scripted mutation',
  ],
  [
    'libs/auth-shared-ts/tests/mutation.test.ts',
    'return navigation and pending lifetime reject every scripted mutation',
  ],
  [
    'libs/game-matchmaking-shared-ts/tests/mutation.test.ts',
    'multiplayer clock and rating properties kill every scripted mutation',
  ],
  [
    'pkgs/billing-root-shared-ts/tests/mutation.test.ts',
    'paid access rejects every scripted mutation',
  ],
  [
    'libs/connect-four-shared-ts/tests/mutation.test.ts',
    'the variant model detects every scripted rules mutation',
  ],
  [
    'libs/connect-four-shared-ts/tests/mutation.test.ts',
    'a syntax-only replay suite cannot certify a scoring change',
  ],
  [
    'libs/game-simulation-shared-ts/tests/mutation.test.ts',
    'authority input invariants detect every scripted mutation',
  ],
  [
    'pkgs/assert-root-shared-ts/tests/mutation.test.ts',
    'assert package rejects every scripted mutation',
  ],
] as const;

const requiredMutants = new Map<string, string>([
  [
    'libs/game-puzzle-shared-ts',
    'tie-losing-attempt reuse-key-across-puzzles overwrite-attempt-outcome double-rate-replay accept-lost-profile-insert overwrite-stale-rating overwrite-stale-deviation overwrite-stale-volatility failed-win solved-loss abandoned-draw use-claimed-strength use-claimed-deviation credit-missing-line reverse-score-delta rate-repeat',
  ],
  [
    'libs/chess-rules-shared-ts',
    'king-capture phantom-castle ignore-pawn-clock move-after-fifty move-with-insufficient-material draw-before-mate invert-timeout-material replace-setup accept-fractional-ply discard-action-mismatch ignore-position-mismatch rewrite-first-position',
  ],
  [
    'libs/quoridor-shared-ts',
    'land-on-occupied-pawn allow-diagonals-before-jump ignore-occupied-landing jump-through-approach-wall jump-through-exit-wall lose-left-diagonal allow-horizontal-overlap forbid-vertical-endpoints allow-wall-crossings ignore-trapped-opponents ignore-fourth-route check-before-placement shorten-wall-span allow-reverse-crossings route-to-wrong-hill keep-spent-wall allow-sixth-hill-wall allow-voluntary-pass allow-out-of-turn-action advertise-foreign-actions expose-foreign-history replay-future-ply accept-fractional-ply discard-illegal-replay-step credit-next-seat rewrite-move-origin miss-hill-victory miss-north-victory',
  ],
  [
    'libs/battleship-shared-ts',
    'expose-unsunk-ship expose-fleet-on-miss target-own-fleet share-opponent-shot-history sink-on-first-hit expose-powered-hull hide-classic-sunk-hull forget-previous-hits accept-overlapping-fleet permit-repeated-target ignore-proposal-suffix recharge-spent-power retarget-spent-neighbour reuse-sunken-hull-hit skip-live-hull-validation skip-replay-hull-validation permit-repeat-sink accept-incomplete-volley reorder-volley replay-spent-power continue-winning-volley resolve-after-victory retain-turn-after-miss award-opponent-victory replay-after-victory',
  ],
  [
    'libs/auth-shared-ts',
    'future-marker off-by-one-expiry escape-local-route loop-back-to-callback',
  ],
  [
    'libs/hearts-shared-ts',
    'undercharge-classic-queen use-classic-spot-queen undercharge-spot-hearts off-suit-can-win charge-incomplete-trick charge-leader-instead-of-winner overwrite-previous-tricks charge-shooter ignore-first-seat-moon use-classic-spot-moon continue-single-deal miss-exact-target discard-cumulative-scores lose-tied-winners permit-any-opening-lead allow-reneging allow-opening-queen-discard block-forced-penalty-discard lead-unbroken-hearts',
  ],
  [
    'libs/permissions-shared-ts',
    'accept-blank-identities swap-request-recipient swap-request-sender give-player-content-access give-author-attempt-access delegate-session-to-host omit-owner-check extend-proof-lifetime accept-future-proof accept-invalid-proof-time skip-export-proof skip-deletion-proof allow-undeclared-action accept-denied-grant',
  ],
  [
    'libs/game-matchmaking-shared-ts',
    'allow-move-at-deadline credit-negative-elapsed-time rewind-next-turn charge-during-pause refund-played-time-on-resume grant-double-increment carry-over-daily-balance reuse-player-deviation-for-opponent rate-first-opponent-only count-opponents-as-games freeze-volatility',
  ],
  [
    'libs/connect-four-shared-ts',
    'award-opponent-point permit-out-of-turn-drop permit-opponent-pop skip-next-round-rotation miss-descending-diagonal continue-after-series-win',
  ],
  [
    'libs/game-simulation-shared-ts',
    'invert-sequence-priority accept-already-committed-sequence alias-incoming-packet admit-input-after-tick-commits admit-one-extra-future-tick overfill-command-queue retain-superseded-input',
  ],
  [
    'pkgs/assert-root-shared-ts',
    'ok-skips-false contains-array-bypass contains-set-bypass positive-allows-zero in-range-upper-bound-off bounded-length-off-by-one crash-allows-returning-handler present-allows-null',
  ],
  [
    'pkgs/billing-root-shared-ts',
    'invert-priority early-expiry extend-grace ignore-confirmation',
  ],
  [
    'pkgs/db-indexes-root-shared-ts',
    'unique-imposter ignore-usage-during-retirement ignore-stats-reset orphan-plan-lease retire-replacement ignore-lease-takeover stale-usage-write reuse-lost-lease erase-new-owner-meta deprecate-after-repair create-without-repair',
  ],
]);

export function verifiedMutantCount(
  input: unknown,
  required: readonly string[]
): number {
  if (!isRecord(input) || !Array.isArray(input['killed']))
    throw new Error('Missing mutation outcomes');
  const ids: unknown[] = input['killed'];
  if (
    required.some((id) => !ids.includes(id)) ||
    ids.length !== input['total'] ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== 'string' || !id.trim())
  )
    throw new Error('Inconsistent mutation outcomes');
  return ids.length;
}

type MutationRuns = readonly {
  readonly output: string;
  readonly label: string;
}[];
function mutationEvidence(results: MutationRuns) {
  const evidence = new Map<string, Record<string, unknown>>();
  for (const result of results) {
    for (const line of Bun.stripANSI(result.output).split('\n')) {
      if (!line.startsWith('MUTATION_EVIDENCE ')) continue;
      const row: unknown = JSON.parse(line.slice('MUTATION_EVIDENCE '.length));
      if (
        !isRecord(row) ||
        typeof row['origin'] !== 'string' ||
        !result.label
          .split(', ')
          .some(
            (name) =>
              row['origin'] === name.slice(1) + '/tests/scripted-mutants.ts'
          ) ||
        evidence.has(row['origin'])
      )
        throw new Error('Expected distinct mutation campaigns');
      evidence.set(row['origin'], row);
    }
  }
  return evidence;
}

export function mutationCounts(results: MutationRuns) {
  const evidence = mutationEvidence(results);
  const campaigns: Record<string, number> = {};
  let total = 0;
  let killed = 0;
  for (const [name, required] of requiredMutants) {
    const path = name + '/tests/scripted-mutants.ts';
    const row = evidence.get(path);
    if (!row || typeof row['total'] !== 'number')
      throw new Error('Missing mutation outcomes for ' + path);
    const kills = verifiedMutantCount(row, required.split(' '));
    campaigns[name] = kills;
    killed += kills;
    total += row['total'];
    evidence.delete(path);
  }
  if (evidence.size) throw new Error('Unexpected mutation campaign');
  return { killed, total, campaigns };
}

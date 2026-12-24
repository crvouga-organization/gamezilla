import { isRecord } from '@platform/workspace-cli-harness/json-narrow';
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
  ['@product/account-privacy-server', [203, 246, 20, 26, 2, 5]],
  ['@product/auth-server', [538, 571, 66, 72, 8, 9]],
  ['@product/auth-shared', [1508, 1570, 152, 160, 29, 52]],
  ['@product/battleship-shared', [1116, 1219, 166, 175, 15, 16]],
  ['@product/billing-server', [2143, 2308, 207, 225, 32, 32]],
  ['@product/billing-shared', [1096, 1099, 102, 107, 22, 27]],
  ['@product/chess-puzzle-shared', [776, 842, 72, 77, 13, 14]],
  ['@product/chess-match-shared', [384, 386, 45, 45, 7, 8]],
  ['@product/connect-four-shared', [1535, 1560, 155, 157, 17, 17]],
  ['@product/friends-shared', [276, 292, 19, 26, 4, 38]],
  ['@product/game-catalog-shared', [4, 4, 1, 1, 1, 2]],
  ['@product/game-matchmaking-shared', [3552, 4025, 331, 372, 54, 60]],
  ['@product/game-puzzle-shared', [6230, 7617, 558, 698, 102, 109]],
  ['@product/game-session-server', [541, 727, 62, 76, 10, 10]],
  ['@product/game-session-shared', [5799, 6302, 586, 616, 62, 64]],
  ['@product/game-simulation-shared', [1325, 1382, 166, 176, 18, 19]],
  ['@product/game-plugins-shared', [43, 43, 2, 2, 2, 4]],
  ['@product/hearts-shared', [1847, 1926, 289, 308, 15, 15]],
  ['@product/light-cycles-shared', [2335, 2449, 277, 291, 20, 20]],
  ['@product/moderation-shared', [268, 305, 38, 46, 9, 9]],
  ['@product/numberlink-shared', [2696, 2784, 326, 335, 24, 25]],
  ['@product/infra-observability-shared', [90, 96, 9, 10, 2, 4]],
  ['@product/permissions-shared', [1896, 2020, 137, 159, 27, 38]],
  ['@product/pong-shared', [2334, 2449, 181, 190, 18, 18]],
  ['@product/quoridor-shared', [690, 731, 95, 104, 9, 9]],
  ['@product/room-app-shared', [101, 111, 18, 19, 2, 4]],
  ['@product/sokoban-mechanics-shared', [408, 420, 41, 43, 4, 4]],
  ['@product/sokoban-shared', [2706, 2789, 300, 305, 18, 19]],
  ['@product/word-tiles-shared', [2488, 2719, 322, 341, 25, 25]],
  ['@platform/assert-shared', [421, 438, 56, 63, 10, 12]],
  ['@platform/sign-in-inhouse-server', [1625, 2217, 181, 243, 30, 31]],
  ['@platform/sign-in-inhouse-shared', [387, 456, 36, 48, 10, 10]],
  ['@platform/payments-paddle-shared', [1125, 1175, 130, 134, 14, 17]],
  ['@platform/payments-shared', [915, 918, 113, 113, 7, 13]],
  ['@platform/payments-stripe-shared', [466, 479, 37, 39, 4, 6]],
  ['@product/chess-rules-shared', [842, 854, 118, 119, 10, 10]],
  ['@platform/clock-shared', [103, 116, 30, 33, 2, 4]],
  ['@platform/database-url-policy-shared', [70, 79, 10, 10, 1, 1]],
  ['@platform/db-indexes-postgres-shared', [606, 617, 65, 65, 6, 6]],
  ['@platform/db-indexes-shared', [2014, 2171, 211, 216, 15, 16]],
  ['@platform/db-seed-shared', [8, 8, 2, 2, 1, 2]],
  ['@platform/db-schema-postgres-shared', [507, 518, 65, 73, 6, 6]],
  ['@platform/db-schema-shared', [2879, 3144, 282, 300, 23, 25]],
  ['@platform/db-schema-sqlite-shared', [225, 254, 34, 35, 4, 5]],
  ['@platform/glicko2-shared', [124, 125, 11, 11, 1, 1]],
  ['@platform/kv-shared', [124, 147, 27, 33, 4, 8]],
  ['@platform/message-shared', [181, 182, 22, 22, 2, 2]],
  ['@platform/openslo-shared', [1373, 1604, 162, 173, 16, 18]],
  ['@platform/policy-shared', [889, 928, 105, 107, 13, 13]],
  ['@platform/room-adapter-memory-shared', [230, 260, 32, 38, 3, 3]],
  ['@platform/room-adapter-web-shared', [322, 413, 52, 70, 5, 5]],
  ['@platform/room-shared', [816, 865, 106, 114, 19, 25]],
  ['@platform/secure-storage-shared', [174, 174, 37, 37, 3, 4]],
  ['@platform/sql-client-postgres-shared', [937, 947, 156, 158, 13, 14]],
  ['@platform/sql-client-shared', [1363, 1375, 269, 281, 20, 20]],
  ['@platform/sql-shared', [465, 476, 39, 43, 4, 7]],
  ['@platform/sync-engine-results-shared', [548, 548, 68, 68, 12, 13]],
  ['@platform/sync-engine-shared', [2552, 2909, 278, 335, 35, 45]],
  ['@platform/turn-game-shared', [582, 643, 89, 97, 7, 12]],
  ['@product/ui-quality-shared', [796, 841, 97, 99, 8, 11]],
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
  ['@product/account-privacy-server', [75, 134, 47, 81]],
  ['@product/auth-server', [164, 195, 83, 116]],
  ['@product/auth-shared', [600, 789, 437, 605]],
  ['@product/battleship-shared', [673, 765, 511, 613]],
  ['@product/billing-server', [758, 862, 419, 537]],
  ['@product/billing-shared', [344, 365, 169, 191]],
  ['@product/chess-puzzle-shared', [289, 331, 236, 286]],
  ['@product/chess-match-shared', [241, 254, 223, 240]],
  ['@product/connect-four-shared', [926, 976, 638, 725]],
  ['@product/friends-shared', [109, 484, 48, 233]],
  ['@product/game-catalog-shared', [2, 4, 1, 2]],
  ['@product/game-matchmaking-shared', [1129, 1350, 720, 994]],
  ['@product/game-puzzle-shared', [1988, 2628, 1321, 1964]],
  ['@product/game-session-server', [186, 268, 100, 182]],
  ['@product/game-session-shared', [2191, 2505, 1779, 2228]],
  ['@product/game-simulation-shared', [803, 863, 464, 536]],
  ['@product/game-plugins-shared', [9, 44, 6, 12]],
  ['@product/hearts-shared', [1114, 1219, 899, 1061]],
  ['@product/light-cycles-shared', [1189, 1300, 1012, 1157]],
  ['@product/moderation-shared', [89, 101, 23, 34]],
  ['@product/numberlink-shared', [1345, 1495, 915, 1101]],
  ['@product/infra-observability-shared', [30, 33, 16, 21]],
  ['@product/permissions-shared', [485, 727, 293, 479]],
  ['@product/pong-shared', [861, 916, 867, 996]],
  ['@product/quoridor-shared', [371, 408, 306, 343]],
  ['@product/room-app-shared', [49, 67, 17, 24]],
  ['@product/sokoban-mechanics-shared', [218, 228, 155, 173]],
  ['@product/sokoban-shared', [1566, 1705, 1033, 1191]],
  ['@product/word-tiles-shared', [1198, 1405, 819, 1040]],
  ['@platform/assert-shared', [221, 243, 180, 200]],
  ['@platform/sign-in-inhouse-server', [631, 970, 350, 628]],
  ['@platform/sign-in-inhouse-shared', [150, 208, 74, 115]],
  ['@platform/payments-paddle-shared', [472, 543, 413, 492]],
  ['@platform/payments-shared', [396, 412, 130, 137]],
  ['@platform/payments-stripe-shared', [182, 218, 146, 184]],
  ['@product/chess-rules-shared', [543, 571, 428, 497]],
  ['@platform/clock-shared', [74, 95, 30, 47]],
  ['@platform/database-url-policy-shared', [27, 31, 17, 25]],
  ['@platform/db-indexes-postgres-shared', [291, 301, 199, 222]],
  ['@platform/db-indexes-shared', [1148, 1279, 564, 679]],
  ['@platform/db-seed-shared', [5, 5, 0, 0]],
  ['@platform/db-schema-postgres-shared', [257, 274, 154, 170]],
  ['@platform/db-schema-shared', [1353, 1536, 655, 839]],
  ['@platform/db-schema-sqlite-shared', [119, 143, 53, 68]],
  ['@platform/glicko2-shared', [69, 72, 20, 22]],
  ['@platform/kv-shared', [73, 111, 10, 25]],
  ['@platform/message-shared', [93, 94, 38, 39]],
  ['@platform/openslo-shared', [695, 909, 459, 694]],
  ['@platform/policy-shared', [482, 513, 353, 401]],
  ['@platform/room-adapter-memory-shared', [138, 147, 55, 68]],
  ['@platform/room-adapter-web-shared', [197, 280, 105, 155]],
  ['@platform/room-shared', [457, 510, 267, 317]],
  ['@platform/secure-storage-shared', [116, 116, 49, 55]],
  ['@platform/sql-client-postgres-shared', [566, 585, 305, 332]],
  ['@platform/sql-client-shared', [740, 762, 257, 280]],
  ['@platform/sql-shared', [182, 219, 31, 41]],
  ['@platform/sync-engine-results-shared', [266, 266, 198, 203]],
  ['@platform/sync-engine-shared', [1446, 1965, 813, 1200]],
  ['@platform/turn-game-shared', [272, 365, 208, 257]],
  ['@product/ui-quality-shared', [412, 574, 214, 338]],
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

const heartsCase = 'product/games/hearts/hearts-shared/tests/mutation.test.ts';
export const mandatoryCases = [
  [
    'product/play/game-puzzle-shared/tests/mutation.test.ts',
    'puzzle outcome, rating and rollback invariants detect every scripted mutation',
  ],
  [
    'product/games/chess/chess-match-shared/tests/mutation.test.ts',
    'chess setup, replay and adjudication reject every scripted mutation',
  ],
  [
    'product/games/quoridor/quoridor-shared/tests/mutation.test.ts',
    'Quoridor walls, jumps and replay detect every scripted mutation',
  ],
  [
    'product/games/quoridor/quoridor-shared/tests/mutation.test.ts',
    'wall placement alone cannot certify pawn jumps',
  ],
  [
    'product/games/battleship/battleship-shared/tests/mutation.test.ts',
    'Battleship privacy and move validation detect every scripted mutation',
  ],
  [
    'product/games/battleship/battleship-shared/tests/mutation.test.ts',
    'opening move validation alone cannot certify hidden fleet privacy',
  ],
  [heartsCase, 'Hearts scoring detects every scripted mutation'],
  [
    heartsCase,
    'opening move validation alone cannot certify the queen penalty',
  ],
  [
    'platform/db/db-indexes-shared/tests/mutation.test.ts',
    'index retirement protects live data under every scripted mutation',
  ],
  [
    'product/permissions/permissions-shared/tests/mutation.test.ts',
    'authorization boundaries detect every scripted mutation',
  ],
  [
    'product/auth/auth-shared/tests/mutation.test.ts',
    'return navigation and pending lifetime reject every scripted mutation',
  ],
  [
    'product/play/game-matchmaking-shared/tests/mutation.test.ts',
    'multiplayer clock and rating properties kill every scripted mutation',
  ],
  [
    'platform/payments/payments-shared/tests/mutation.test.ts',
    'paid access rejects every scripted mutation',
  ],
  [
    'product/games/connect-four/connect-four-shared/tests/mutation.test.ts',
    'the variant model detects every scripted rules mutation',
  ],
  [
    'product/games/connect-four/connect-four-shared/tests/mutation.test.ts',
    'a syntax-only replay suite cannot certify a scoring change',
  ],
  [
    'product/play/game-simulation-shared/tests/mutation.test.ts',
    'authority input invariants detect every scripted mutation',
  ],
  [
    'platform/std/assert-shared/tests/mutation.test.ts',
    'assert package rejects every scripted mutation',
  ],
] as const;

const requiredMutants = new Map<string, string>([
  [
    'product/play/game-puzzle-shared',
    'tie-losing-attempt reuse-key-across-puzzles overwrite-attempt-outcome double-rate-replay accept-lost-profile-insert overwrite-stale-rating overwrite-stale-deviation overwrite-stale-volatility failed-win solved-loss abandoned-draw use-claimed-strength use-claimed-deviation credit-missing-line reverse-score-delta rate-repeat',
  ],
  [
    'product/games/chess/chess-match-shared',
    'king-capture phantom-castle ignore-pawn-clock move-after-fifty move-with-insufficient-material draw-before-mate invert-timeout-material replace-setup accept-fractional-ply discard-action-mismatch ignore-position-mismatch rewrite-first-position',
  ],
  [
    'product/games/quoridor/quoridor-shared',
    'land-on-occupied-pawn allow-diagonals-before-jump ignore-occupied-landing jump-through-approach-wall jump-through-exit-wall lose-left-diagonal allow-horizontal-overlap forbid-vertical-endpoints allow-wall-crossings ignore-trapped-opponents ignore-fourth-route check-before-placement shorten-wall-span allow-reverse-crossings route-to-wrong-hill keep-spent-wall allow-sixth-hill-wall allow-voluntary-pass allow-out-of-turn-action advertise-foreign-actions expose-foreign-history replay-future-ply accept-fractional-ply discard-illegal-replay-step credit-next-seat rewrite-move-origin miss-hill-victory miss-north-victory',
  ],
  [
    'product/games/battleship/battleship-shared',
    'expose-unsunk-ship expose-fleet-on-miss target-own-fleet share-opponent-shot-history sink-on-first-hit expose-powered-hull hide-classic-sunk-hull forget-previous-hits accept-overlapping-fleet permit-repeated-target ignore-proposal-suffix recharge-spent-power retarget-spent-neighbour reuse-sunken-hull-hit skip-live-hull-validation skip-replay-hull-validation permit-repeat-sink accept-incomplete-volley reorder-volley replay-spent-power continue-winning-volley resolve-after-victory retain-turn-after-miss award-opponent-victory replay-after-victory',
  ],
  [
    'product/auth/auth-shared',
    'future-marker off-by-one-expiry escape-local-route loop-back-to-callback',
  ],
  [
    'product/games/hearts/hearts-shared',
    'undercharge-classic-queen use-classic-spot-queen undercharge-spot-hearts off-suit-can-win charge-incomplete-trick charge-leader-instead-of-winner overwrite-previous-tricks charge-shooter ignore-first-seat-moon use-classic-spot-moon continue-single-deal miss-exact-target discard-cumulative-scores lose-tied-winners permit-any-opening-lead allow-reneging allow-opening-queen-discard block-forced-penalty-discard lead-unbroken-hearts',
  ],
  [
    'product/permissions/permissions-shared',
    'accept-blank-identities swap-request-recipient swap-request-sender give-player-content-access give-author-attempt-access delegate-session-to-host omit-owner-check extend-proof-lifetime accept-future-proof accept-invalid-proof-time skip-export-proof skip-deletion-proof allow-undeclared-action accept-denied-grant',
  ],
  [
    'product/play/game-matchmaking-shared',
    'allow-move-at-deadline credit-negative-elapsed-time rewind-next-turn charge-during-pause refund-played-time-on-resume grant-double-increment carry-over-daily-balance reuse-player-deviation-for-opponent rate-first-opponent-only count-opponents-as-games freeze-volatility',
  ],
  [
    'product/games/connect-four/connect-four-shared',
    'award-opponent-point permit-out-of-turn-drop permit-opponent-pop skip-next-round-rotation miss-descending-diagonal continue-after-series-win',
  ],
  [
    'product/play/game-simulation-shared',
    'invert-sequence-priority accept-already-committed-sequence alias-incoming-packet admit-input-after-tick-commits admit-one-extra-future-tick overfill-command-queue retain-superseded-input',
  ],
  [
    'platform/std/assert-shared',
    'ok-skips-false contains-array-bypass contains-set-bypass positive-allows-zero in-range-upper-bound-off bounded-length-off-by-one crash-allows-returning-handler present-allows-null',
  ],
  [
    'platform/payments/payments-shared',
    'invert-priority early-expiry extend-grace ignore-confirmation',
  ],
  [
    'platform/db/db-indexes-shared',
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

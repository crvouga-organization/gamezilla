import { storedSpecAt } from '@platform/conformance-server/stored-contexts';
import type { MetricContract } from '@platform/observability-shared/metric-contract';
import { otlpGaugeRequest } from '@platform/observability-shared/otlp-gauge';
import { technicalName } from '@product/product-identity-shared/technical-names';

export const MATCHMAKING_CHECKS = [
  'journeys.matchmaking-battleship',
  'journeys.matchmaking-chess',
  'journeys.matchmaking-connect-four',
  'journeys.matchmaking-hearts',
  'journeys.matchmaking-light-cycles',
  'journeys.matchmaking-light-cycles-3',
  'journeys.matchmaking-light-cycles-4',
  'journeys.matchmaking-pong',
  'journeys.matchmaking-quoridor',
  'journeys.matchmaking-quoridor-four',
  'journeys.matchmaking-quoridor-hill',
  'journeys.matchmaking-word-tiles',
  'journeys.matchmaking-word-tiles-3',
  'journeys.matchmaking-word-tiles-4',
] as const;

export const SYNTHETIC_CHECKS = [
  'auth.sign-in',
  'battleship.battleship-health',
  'billing.payments',
  'connect-four.connect-four-health',
  'feedback.receiving-bug-reports',
  'friends.friends-health',
  'journeys.back-from-quoridor',
  'journeys.battleship-game',
  'journeys.chess-puzzle-history',
  'journeys.connect-four-game',
  'journeys.critical-journeys',
  'journeys.every-screen-opening',
  'journeys.first-opening',
  'journeys.game-session',
  'journeys.hearts-first-trick',
  'journeys.hearts-start',
  'journeys.join-and-offline',
  'journeys.light-cycles-start',
  ...MATCHMAKING_CHECKS,
  'journeys.multiplayer-game',
  'journeys.numberlink-packs',
  'journeys.pong-game',
  'journeys.quoridor-game',
  'journeys.recover-game-session',
  'journeys.reopening',
  'journeys.return-to-quoridor',
  'journeys.sokoban-packs',
  'journeys.subscribe-and-manage',
  'journeys.word-tiles-start',
  'observatory.observatory-health',
  'profile.finding-a-person',
  'profile.profile-health',
  'quoridor.quoridor-health',
  'runtime.connected-services',
  'runtime.data-copies',
  'runtime.declared-environment',
  'runtime.reaching-the-app',
  'runtime.request-records',
  'runtime.serving-people',
  'runtime.stored-files',
  'spaces.live-updates',
  'spaces.spaces',
] as const;

export const RESTORE_DRILL_CHECK = 'runtime.restoring-a-copy';

const DATABASE_HYGIENE_CHECK = 'runtime.database-hygiene';
const DATABASE_PERFORMANCE_CHECK = 'runtime.database-performance';
const COST_EFFICIENCY_CHECK = 'runtime.cost-efficiency';

export const RECORDED_CHECKS = [
  ...SYNTHETIC_CHECKS,
  RESTORE_DRILL_CHECK,
  DATABASE_HYGIENE_CHECK,
  DATABASE_PERFORMANCE_CHECK,
  COST_EFFICIENCY_CHECK,
] as const;
export type RecordedCheck = (typeof RECORDED_CHECKS)[number];

export type SyntheticCheck = (typeof SYNTHETIC_CHECKS)[number];

export const SYNTHETIC_CHECK_DIMENSION = 'app.synthetic.check';

export const SYNTHETIC_CHECK_METRIC: MetricContract = {
  name: 'synthetic.check.result',
  description:
    'One sample per live feature per Health run: 1 when every scenario it decided passed, 0 when any failed or it decided none',
  type: 'gauge',
  unit: '{result}',
  dimensions: { [SYNTHETIC_CHECK_DIMENSION]: RECORDED_CHECKS },
  environmentScoped: true,
};

const SYNTHETIC_CHECK_NAMES: ReadonlySet<string> = new Set<string>(
  SYNTHETIC_CHECKS
);

function isSyntheticCheck(name: string): name is SyntheticCheck {
  return SYNTHETIC_CHECK_NAMES.has(name);
}

export function checkOfFeature(featureUri: string): SyntheticCheck | null {
  const spec = storedSpecAt(featureUri);
  const feature = /^([a-z0-9-]+)\.feature$/.exec(spec?.file ?? '')?.[1];
  if (spec === null || feature === undefined) return null;
  const name = `${spec.context}.${feature}`;
  return isSyntheticCheck(name) ? name : null;
}

export type FeatureVerdict = {
  readonly featureUri: string;
  readonly statuses: readonly ('pass' | 'fail')[];
};

export type CheckResult = {
  readonly check: SyntheticCheck;
  readonly passed: boolean;
};

export function checkResults(
  verdicts: readonly FeatureVerdict[]
): readonly CheckResult[] {
  return verdicts.map((verdict) => {
    const check = checkOfFeature(verdict.featureUri);
    if (check === null) {
      throw new Error(
        `observability: ${verdict.featureUri} is a live feature with no synthetic check name; add it to SYNTHETIC_CHECKS in product/infrastructure/infra-observability-server/src/synthetic-checks.ts`
      );
    }
    return {
      check,
      passed:
        verdict.statuses.length > 0 &&
        verdict.statuses.every((status) => status === 'pass'),
    };
  });
}

export const SYNTHETIC_SERVICE_NAME = technicalName(['health']);

export function checkResultsRequest(input: {
  readonly results: readonly CheckResult[];
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
}): unknown {
  return otlpGaugeRequest({
    contract: SYNTHETIC_CHECK_METRIC,
    service: { name: SYNTHETIC_SERVICE_NAME, version: input.version },
    environment: input.environment,
    atMs: input.atMs,
    readings: input.results.map((result) => ({
      attributes: { [SYNTHETIC_CHECK_DIMENSION]: result.check },
      value: result.passed ? 1 : 0,
    })),
  });
}

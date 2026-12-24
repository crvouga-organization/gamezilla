import { describe, expect, test } from 'bun:test';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  createArchiveMetricSource,
  staticMetricSource,
} from '@platform/observability-archive-shared/metric-archive';
import { metricPointsOf } from '@platform/observability-archive-shared/otlp-metric-points';
import {
  checkResultsRequest,
  type SyntheticCheck,
} from '@product/infra-observability-server/synthetic-checks';
import {
  confirmCheckResults,
  featureVerdicts,
  recordCheckResults,
} from './health-check-results';

const RUN_AT = 1_790_000_000_000;

const record = (
  specUri: string,
  statuses: readonly ('pass' | 'fail')[]
): EvidenceRecord => ({
  specUri,
  kind: 'behavior',
  specSha256: 'x',
  packageName: '@apps/stack',
  obligations: statuses.map((status, i) => ({
    id: `scenario:${String(i)}`,
    layer: 'release',
    status,
  })),
});

function readsEachFeatureVerdict(): void {
  expect(
    featureVerdicts({
      featureUris: [
        'product/auth/specs/sign-in.feature',
        'product/spaces/specs/spaces.feature',
      ],
      records: [record('product/auth/specs/sign-in.feature', ['pass', 'fail'])],
    })
  ).toEqual([
    {
      featureUri: 'product/auth/specs/sign-in.feature',
      statuses: ['pass', 'fail'],
    },
    { featureUri: 'product/spaces/specs/spaces.feature', statuses: [] },
  ]);
}

const SIGN_IN = [
  {
    featureUri: 'product/auth/specs/sign-in.feature',
    statuses: ['pass' as const],
  },
];

async function recordsChecksInTheArchive(): Promise<void> {
  const store = new ObjectStoreImplInMemory();
  const outcome = await recordCheckResults({
    verdicts: SIGN_IN,
    environment: 'prd',
    version: 'abc',
    store,
    nowMs: RUN_AT,
  });
  expect(outcome).toEqual({
    recorded: true,
    checks: 1,
    names: ['auth.sign-in'],
  });
  const keys = await store.listKeys('telemetry/prd/metrics/');
  expect(keys).toHaveLength(1);
  const stored = await store.get(keys[0] ?? '');
  expect(await new Response(stored?.body).text()).toContain('"auth.sign-in"');
}

async function saysWhyItCouldNotRecord(): Promise<void> {
  const base = {
    verdicts: SIGN_IN,
    environment: 'prd',
    version: 'abc',
    nowMs: RUN_AT,
  };
  expect(
    await recordCheckResults({
      ...base,
      verdicts: [],
      store: new ObjectStoreImplInMemory(),
    })
  ).toEqual({ recorded: false, reason: 'the run selected no live feature' });
  const refusing = new ObjectStoreImplInMemory();
  refusing.armFault(new Error('ECONNRESET'));
  expect(await recordCheckResults({ ...base, store: refusing })).toEqual({
    recorded: false,
    reason: 'the telemetry archive did not store the results (ECONNRESET)',
  });
}

describe('a health run', () => {
  test(
    'reads each selected feature verdict from its evidence, and none for a feature that decided nothing',
    readsEachFeatureVerdict
  );

  test(
    'records its checks as one metrics document in the telemetry archive',
    recordsChecksInTheArchive
  );

  test(
    'says why it could not record, and never throws',
    saysWhyItCouldNotRecord
  );
});

function sentFor(checks: readonly SyntheticCheck[], version = 'abc') {
  return metricPointsOf(
    checkResultsRequest({
      results: checks.map((check) => ({ check, passed: true })),
      environment: 'prd',
      atMs: RUN_AT,
      version,
    })
  );
}

function confirmationBase() {
  return {
    checks: ['auth.sign-in', 'spaces.spaces'],
    environment: 'prd',
    version: 'abc',
    sinceMs: RUN_AT,
    nowMs: RUN_AT + 60_000,
  };
}

async function confirmsWhatTheArchiveHolds(): Promise<void> {
  const store = new ObjectStoreImplInMemory();
  for (const featureUri of [
    'product/auth/specs/sign-in.feature',
    'product/spaces/specs/spaces.feature',
  ]) {
    await recordCheckResults({
      verdicts: [{ featureUri, statuses: ['pass'] }],
      environment: 'prd',
      version: 'abc',
      store,
      nowMs: RUN_AT,
    });
  }
  expect(
    await confirmCheckResults({
      ...confirmationBase(),
      source: createArchiveMetricSource({
        store,
        environment: 'prd',
        now: () => RUN_AT + 60_000,
        compact: false,
      }),
    })
  ).toEqual({ confirmed: true });
}

async function countsOnlyThisRunsVersion(): Promise<void> {
  const outcome = await confirmCheckResults({
    ...confirmationBase(),
    source: staticMetricSource([
      ...sentFor(['auth.sign-in']),
      ...sentFor(['spaces.spaces'], 'older'),
    ]),
  });
  expect(outcome.confirmed).toBe(false);
}

async function acknowledgedWriteThatNeverLandsIsAFailure(): Promise<void> {
  const outcome = await confirmCheckResults({
    ...confirmationBase(),
    source: staticMetricSource(sentFor(['auth.sign-in'])),
  });
  expect(outcome.confirmed).toBe(false);
  if (!outcome.confirmed) {
    expect(outcome.reason).toContain('1 of 2');
    expect(outcome.reason).toContain('spaces.spaces');
  }
}

async function unreadableArchiveIsAFailure(): Promise<void> {
  const outcome = await confirmCheckResults({
    ...confirmationBase(),
    source: {
      points: async () => {
        throw new Error('503');
      },
    },
  });
  expect(outcome).toEqual({
    confirmed: false,
    reason: 'the telemetry archive could not be read: 503',
  });
}

describe('reading a run’s results back', () => {
  test(
    'confirms every recorded check from the archive',
    confirmsWhatTheArchiveHolds
  );

  test(
    'counts only results this run’s version sent',
    countsOnlyThisRunsVersion
  );

  // regression: health-results-acknowledged-then-dropped
  test(
    'an acknowledged write that never lands is a failure naming the missing checks',
    acknowledgedWriteThatNeverLandsIsAFailure
  );

  test(
    'an archive that cannot be read is a failure, never a pass',
    unreadableArchiveIsAFailure
  );
});

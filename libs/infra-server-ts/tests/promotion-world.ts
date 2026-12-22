import {
  type Deployment,
  deploymentsOf,
} from '@libs/infra-server-ts/cloudflare-wire';
import type { PromotePorts } from '@libs/infra-server-ts/promote';
import type { CommitRelation } from '@libs/infra-server-ts/promotion';
import { type CloudflareCall, healthy } from '@libs/infra-server-ts/rollback';
import {
  dict,
  type Infer,
  list,
  num,
  parseShape,
  shape,
  text,
} from '@libs/infra-server-ts/wire-shape';

export const OLD_VERSION = '11111111-1111-4111-8111-111111111111';
export const NEW_VERSION = '22222222-2222-4222-8222-222222222222';
export const OLD_COMMIT = 'a'.repeat(40);
export const NEW_COMMIT = 'b'.repeat(40);
export const URLS = [
  'https://app.test/api/health/ready',
  'https://api.app.test/api/health/ready',
];
export const REQUEST = {
  accountId: 'acct',
  workerName: 'app-prod',
  healthUrls: URLS,
  versionId: NEW_VERSION,
  previous: OLD_VERSION,
  artifact: 'd'.repeat(64),
  manifest: 'e'.repeat(64),
  commit: NEW_COMMIT,
  crons: ['* * * * *'],
  canary: {
    canaryPercentage: 10,
    baselineSamples: 2,
    canarySamples: 2,
    canaryWarmupSamples: 0,
    sampleIntervalMs: 0,
    probeTimeoutMs: 5000,
    settleMs: 0,
    propagationTimeoutMs: 5000,
    maxErrorRate: 0,
    maxLatencyMultiplier: 3,
    minLatencyHeadroomMs: 1000,
    absoluteLatencyCeilingMs: 4000,
    toleratedSlowProbes: 1,
  },
};

const postedShape = shape({
  versions: list(shape({ version_id: text, percentage: num })),
  annotations: dict(text),
});

type Posted = Infer<typeof postedShape>;

type WorldOptions = {
  readonly relation: CommitRelation;
  readonly noInitialDeployment?: boolean;
  readonly liveCommit?: string | undefined;
  readonly healthy?: (
    version: string,
    versions: readonly {
      readonly version_id: string;
      readonly percentage: number;
    }[]
  ) => boolean;
  readonly probeLatencyMs?: (
    versions: readonly {
      readonly version_id: string;
      readonly percentage: number;
    }[]
  ) => number;
  readonly moveAfterFirstRead?: boolean;
  readonly schedules?: readonly string[];
};

function liveAnnotations(options: WorldOptions): Record<string, string> {
  if (!('liveCommit' in options)) return { 'workers/message': OLD_COMMIT };
  return options.liveCommit === undefined
    ? {}
    : { 'workers/message': options.liveCommit };
}

function initialDeployments(options: WorldOptions) {
  if (options.noInitialDeployment) return [];
  return [
    {
      created_on: '2026-12-01T00:00:00Z',
      versions: [{ version_id: OLD_VERSION, percentage: 100 }],
      annotations: liveAnnotations(options),
    },
  ];
}

function deploymentsFor(
  options: WorldOptions,
  posts: readonly Posted[],
  moved: boolean
) {
  return [
    ...initialDeployments(options),
    ...posts.map((posted, index) => ({
      created_on: `2026-12-01T00:0${String(index + 1)}:00Z`,
      versions: posted.versions,
      annotations: posted.annotations,
    })),
    ...(moved
      ? [
          {
            created_on: '2026-12-01T00:30:00Z',
            versions: [{ version_id: NEW_VERSION, percentage: 100 }],
            annotations: { 'workers/message': NEW_COMMIT },
          },
        ]
      : []),
  ];
}

function versionFor(path: string) {
  for (const [id, commit] of [
    [NEW_VERSION, NEW_COMMIT],
    [OLD_VERSION, OLD_COMMIT],
  ]) {
    if (path.endsWith(`/versions/${id}`))
      return {
        id,
        annotations: {
          'workers/message': `${commit} sha256:${REQUEST.artifact}`,
        },
      };
  }
  throw new Error('Unknown test version');
}

export function world(options: WorldOptions) {
  let live = options.noInitialDeployment ? '' : OLD_VERSION;
  let clockMs = 1_000;
  let activeVersions: readonly { version_id: string; percentage: number }[] =
    options.noInitialDeployment
      ? []
      : [{ version_id: OLD_VERSION, percentage: 100 }];
  const posts: Posted[] = [];
  const postPaths: string[] = [];
  const puts: unknown[] = [];
  let reads = 0;
  const call: CloudflareCall = async (method, path, body) => {
    if (method === 'PUT') {
      puts.push(body);
      return {};
    }
    if (method === 'POST') {
      const posted = parseShape(postedShape, body, 'posted deployment');
      postPaths.push(path);
      posts.push(posted);
      activeVersions = posted.versions;
      live =
        [...posted.versions].sort((a, b) => b.percentage - a.percentage)[0]
          ?.version_id ?? '';
      return {};
    }
    if (path.includes('/versions/')) return versionFor(path);
    if (path.endsWith('/schedules')) {
      if (puts.length) return { schedules: puts.at(-1) };
      return {
        schedules: (options.schedules ?? ['* * * * *']).map((cron) => ({
          cron,
        })),
      };
    }
    reads += 1;
    const moved = options.moveAfterFirstRead === true && reads > 1;
    return { deployments: deploymentsFor(options, posts, moved) };
  };
  const ports: PromotePorts = {
    call,
    relation: async () => options.relation,
    probe: async () => {
      clockMs += options.probeLatencyMs?.(activeVersions) ?? 10;
      return (options.healthy ?? (() => true))(live, activeVersions);
    },
    sleep: async () => undefined,
    log: () => undefined,
    now: () => clockMs,
  };
  return { ports, posts, postPaths, puts, live: () => live };
}

export function lostRollbackResponse(
  w: ReturnType<typeof world>,
  fault:
    | 'accepted'
    | 'outage'
    | 'ignored'
    | 'foreign'
    | 'intervening'
    | 'unreadable'
) {
  const probes: string[] = [];
  let writes = 0;
  let confirmations = 0;
  const ports: PromotePorts = {
    ...w.ports,
    probe: async (url) => {
      if (writes === 0) return w.posts.length === 0;
      probes.push(url);
      return fault !== 'outage';
    },
    call: async (method, path, body) => {
      if (method === 'GET' && writes > 0) {
        confirmations += 1;
        if (fault === 'unreadable') throw new Error('listing unavailable');
      }
      if (method !== 'POST' || !path.endsWith('?force=true'))
        return w.ports.call(method, path, body);
      writes += 1;
      if (fault === 'intervening')
        await w.ports.call('POST', path, {
          versions: [
            {
              version_id: '44444444-4444-4444-8444-444444444444',
              percentage: 100,
            },
          ],
          annotations: { 'workers/message': 'd'.repeat(40) },
        });
      if (fault === 'foreign')
        await w.ports.call('POST', path, {
          versions: [{ version_id: OLD_VERSION, percentage: 100 }],
          annotations: {
            'workers/message': 'rollback by a different operator',
          },
        });
      else if (fault !== 'ignored') await w.ports.call(method, path, body);
      throw new DOMException('lost rollback response', 'TimeoutError');
    },
  };
  return {
    ports,
    probes,
    writes: () => writes,
    confirmations: () => confirmations,
  };
}

function minuteStamps(prefix: string): () => string {
  let minute = 0;
  return () => {
    minute += 1;
    return `${prefix}${String(minute).padStart(2, '0')}:00Z`;
  };
}

export const nextCreatedOn = minuteStamps('2026-11-30T08:');
export function deployed(versionId: string, message = 'abc123'): Deployment {
  return {
    created_on: nextCreatedOn(),
    versions: [{ version_id: versionId, percentage: 100 }],
    annotations: { 'workers/message': message },
  };
}

export function cloudflare(deployments: readonly Deployment[]): {
  readonly call: CloudflareCall;
  readonly posts: unknown[];
  readonly paths: string[];
} {
  const posts: unknown[] = [];
  const paths: string[] = [];
  const history = [...deployments];
  return {
    posts,
    paths,
    call: async (method, path, body) => {
      if (method === 'GET') return { deployments: history };
      if (method === 'POST')
        history.push(
          ...deploymentsOf({
            deployments: [
              {
                created_on: nextCreatedOn(),
                ...(typeof body === 'object' ? body : {}),
              },
            ],
          })
        );
      paths.push(path);
      posts.push(body);
      return {};
    },
  };
}

export function readinessFixture() {
  const postgres = {
    status: 'pass',
    componentType: 'datastore',
    observedUnit: 'ms',
    observedValue: 8,
    time: '2026-12-01T00:00:00.000Z',
  };
  const requestStart = Date.parse(postgres.time);
  const pubsub = { ...postgres, componentType: 'component' };
  const healthyChecks = {
    'postgres:responseTime': [postgres],
    'pubsub:responseTime': [pubsub],
  };
  const readyHeaders = {
    'content-type': 'application/health+json; charset=utf-8',
    'cache-control': 'no-store',
  };

  function checkProduction(
    url: string,
    body: unknown,
    headers = readyHeaders,
    elapsed = 80
  ) {
    let now = requestStart;
    return healthy(
      url,
      5000,
      {},
      {
        now: () => now,
        send: async () => {
          now += elapsed;
          return Response.json(body, { headers });
        },
        report: () => undefined,
      }
    );
  }

  return {
    postgres,
    pubsub,
    requestStart,
    healthyChecks,
    readyHeaders,
    checkProduction,
  };
}

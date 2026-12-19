import type { PromotePorts } from '@libs/infra-server-ts/promote';
import type { CommitRelation } from '@libs/infra-server-ts/promotion';
import type { CloudflareCall } from '@libs/infra-server-ts/rollback';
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
  commit: NEW_COMMIT,
  crons: ['* * * * *'],
  canary: {
    canaryPercentage: 10,
    baselineSamples: 2,
    canarySamples: 2,
    sampleIntervalMs: 0,
    probeTimeoutMs: 5000,
    settleMs: 0,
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
    if (path.endsWith(`/versions/${NEW_VERSION}`)) {
      return {
        id: NEW_VERSION,
        annotations: { 'workers/message': NEW_COMMIT },
      };
    }
    if (path.endsWith('/schedules')) {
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

import type { HttpClient } from '@platform/http-client-shared/types';
import { planetScaleTarget } from '@platform/observability-cli-server/production-diagnostics';
import { isRecord } from './json-shape';
import {
  type AgentFailure,
  agentFailuresFromApi,
  type ClosedPlanetscaleIssue,
  type LiveIndex,
  PLANETSCALE_LABEL,
  type PlanetscaleReading,
  planPlanetscaleIssues,
  type Recommendation,
  recommendationFromApi,
  type WantedIssue,
} from './planetscale-issues';
import { FACTORY_READY_LABEL } from './slo-failure-issues';

const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const DENIED: ReadonlySet<number> = new Set([401, 403, 404]);

export type Env = Readonly<Record<string, string | undefined>>;

type Gh = (args: readonly string[], input?: string) => string;

export type PlanetscaleIo = {
  readonly gh: Gh;
  readonly http: HttpClient;
  readonly readLiveIndexes: (env: Env) => Promise<readonly LiveIndex[]>;
  readonly nowMs: () => number;
  readonly print: (line: string) => void;
};

export function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? '';
  if (value === '') throw new Error(`${name} is not set`);
  return value;
}

async function readPlanetscale(
  io: PlanetscaleIo,
  env: Env,
  url: string
): Promise<unknown | 'denied'> {
  const response = await io.http.fetch(url, {
    headers: {
      authorization: `${required(env, 'PLANETSCALE_SERVICE_TOKEN_ID')}:${required(env, 'PLANETSCALE_SERVICE_TOKEN')}`,
      accept: 'application/json',
    },
    redirect: 'error',
  });
  if (DENIED.has(response.status)) return 'denied';
  if (!response.ok)
    throw new Error(`PlanetScale answered HTTP ${String(response.status)}`);
  return response.json();
}

async function readRecommendations(
  io: PlanetscaleIo,
  env: Env,
  databaseUrl: string
): Promise<readonly Recommendation[] | 'denied'> {
  const found: Recommendation[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const answer = await readPlanetscale(
      io,
      env,
      `${databaseUrl}/schema-recommendations?state=open&per_page=${String(PAGE_SIZE)}&page=${String(page)}`
    );
    if (answer === 'denied') return 'denied';
    if (!isRecord(answer) || !Array.isArray(answer['data']))
      throw new Error('PlanetScale recommendations were not a list');
    for (const entry of answer['data']) {
      const recommendation = recommendationFromApi(entry);
      if (recommendation !== null) found.push(recommendation);
    }
    if (typeof answer['next_page'] !== 'number') return found;
  }
  throw new Error('PlanetScale recommendations did not end');
}

async function readAgent(
  io: PlanetscaleIo,
  env: Env,
  branchUrl: string
): Promise<readonly AgentFailure[] | 'unknown'> {
  const answer = await readPlanetscale(
    io,
    env,
    `${branchUrl}/insights/agent/runs?per_page=${String(PAGE_SIZE)}`
  );
  if (answer === 'denied') {
    io.print(
      '::notice title=PlanetScale::The token cannot read Insights agent runs, so failed runs are not raised'
    );
    return 'unknown';
  }
  return agentFailuresFromApi(answer);
}

function listIssues(
  gh: Gh,
  repository: string,
  state: 'open' | 'closed'
): ClosedPlanetscaleIssue[] {
  const parsed: unknown = JSON.parse(
    gh([
      'issue',
      'list',
      '--repo',
      repository,
      '--state',
      state,
      '--label',
      PLANETSCALE_LABEL,
      '--limit',
      '200',
      '--json',
      'number,body,closedAt,stateReason',
    ]) || '[]'
  );
  if (!Array.isArray(parsed)) throw new Error('issue list was not a list');
  return parsed.flatMap((entry: unknown) =>
    isRecord(entry) &&
    typeof entry['number'] === 'number' &&
    typeof entry['body'] === 'string'
      ? [
          {
            number: entry['number'],
            body: entry['body'],
            closedAtMs: Date.parse(String(entry['closedAt'])) || 0,
            declined: entry['stateReason'] === 'NOT_PLANNED',
          },
        ]
      : []
  );
}

function ensureLabel(gh: Gh, repository: string): void {
  gh([
    'label',
    'create',
    PLANETSCALE_LABEL,
    '--repo',
    repository,
    '--color',
    'fbca04',
    '--description',
    'PlanetScale Insights reports a production database problem',
    '--force',
  ]);
}

function openIssue(
  gh: Gh,
  repository: string,
  owner: string,
  item: WantedIssue
): void {
  gh(
    [
      'issue',
      'create',
      '--repo',
      repository,
      '--title',
      item.title,
      '--label',
      PLANETSCALE_LABEL,
      ...(item.factory ? ['--label', FACTORY_READY_LABEL] : []),
      ...(owner === '' ? [] : ['--assignee', owner]),
      '--body-file',
      '-',
    ],
    item.body
  );
}

function agentReading(
  runs: readonly AgentFailure[] | 'unknown'
): Pick<PlanetscaleReading, 'agent' | 'agentFailures'> {
  if (runs === 'unknown') return { agent: 'unknown', agentFailures: [] };
  return {
    agent: runs.length > 0 ? 'failing' : 'healthy',
    agentFailures: runs,
  };
}

export async function syncPlanetscaleIssues(
  env: Env,
  io: PlanetscaleIo
): Promise<void> {
  const { gh } = io;
  const repository = required(env, 'GITHUB_REPOSITORY');
  const branchUrl = planetScaleTarget(required(env, 'PRODUCT_IDENTITY'));
  const databaseUrl = branchUrl.replace(/\/branches\/main$/, '');
  const [recommendations, agentRuns, indexes] = await Promise.all([
    readRecommendations(io, env, databaseUrl),
    readAgent(io, env, branchUrl),
    io.readLiveIndexes(env),
  ]);
  const plan = planPlanetscaleIssues({
    reading: { recommendations, ...agentReading(agentRuns), indexes },
    open: listIssues(gh, repository, 'open'),
    closed: listIssues(gh, repository, 'closed'),
    nowMs: io.nowMs(),
  });
  if (plan.create.length > 0) ensureLabel(gh, repository);
  for (const item of plan.create)
    openIssue(gh, repository, env['CI_TRIAGE_OWNER'] ?? '', item);
  for (const { number, item } of plan.update)
    gh(
      [
        'issue',
        'edit',
        String(number),
        '--repo',
        repository,
        '--body-file',
        '-',
      ],
      item.body
    );
  for (const number of plan.close)
    gh([
      'issue',
      'close',
      String(number),
      '--repo',
      repository,
      '--reason',
      'completed',
      '--comment',
      'PlanetScale or the live catalog no longer shows this problem.',
    ]);
  for (const item of plan.overflow)
    io.print(
      `::warning title=PlanetScale::${item.title} waits because the open issue cap is reached`
    );
  io.print(
    `planetscale issues: ${String(plan.create.length)} opened, ${String(plan.update.length)} updated, ${String(plan.close.length)} closed, ${String(plan.settled.length)} already gone or retiring, ${String(plan.overflow.length)} over the cap`
  );
}

import { isRecord } from './json-shape';

export const PLANETSCALE_LABEL = 'planetscale-insight';

export const MAX_OPEN_PLANETSCALE_ISSUES = 10;

export const REPAIRED_COOLDOWN_MS = 7 * 86_400_000;

const MARKER = /<!-- planetscale-insight:([a-z]+:[a-z0-9_-]+) -->/;
const INDEX_DDL =
  /\bINDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?(?:"?[\w$]+"?\.)?"?([\w$]+)"?\s*;?\s*$/i;
const OWNED_INDEX = /^autoidx_/;
const EXISTING_INDEX_TYPES: ReadonlySet<string> = new Set([
  'unused_index',
  'duplicate_index',
  'bloated_index',
]);
const TITLE_LIMIT = 160;
const DDL_LIMIT = 4_000;
const REASON_LIMIT = 300;

export type Recommendation = {
  readonly number: number;
  readonly type: string;
  readonly title: string;
  readonly table: string;
  readonly ddl: string;
  readonly url: string;
};

export type LiveIndex = {
  readonly name: string;
  readonly retiring: boolean;
};

export type AgentFailure = {
  readonly runType: string;
  readonly reason: string;
};

export type PlanetscaleReading = {
  readonly recommendations: readonly Recommendation[] | 'denied';
  readonly agent: 'healthy' | 'failing' | 'unknown';
  readonly agentFailures?: readonly AgentFailure[];
  readonly indexes: readonly LiveIndex[];
};

export type PlanetscaleIssue = {
  readonly number: number;
  readonly body: string;
};

export type ClosedPlanetscaleIssue = PlanetscaleIssue & {
  readonly closedAtMs: number;
  readonly declined: boolean;
};

export type WantedIssue = {
  readonly key: string;
  readonly title: string;
  readonly body: string;
  readonly factory: boolean;
};

export type PlanetscaleIssuePlan = {
  readonly create: readonly WantedIssue[];
  readonly update: readonly {
    readonly number: number;
    readonly item: WantedIssue;
  }[];
  readonly close: readonly number[];
  readonly settled: readonly Recommendation[];
  readonly overflow: readonly WantedIssue[];
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function inline(value: string): string {
  return value.replace(/[`<>@\s]+/g, ' ').trim();
}

export function recommendationFromApi(value: unknown): Recommendation | null {
  if (!isRecord(value) || typeof value['number'] !== 'number') return null;
  if (!Number.isSafeInteger(value['number'])) return null;
  const type = text(value['recommendation_type']);
  const state = text(value['state']);
  if (!/^[a-z_]+$/.test(type) || (state !== '' && state !== 'open')) {
    return null;
  }
  const url = text(value['html_url']);
  return {
    number: value['number'],
    type,
    title: inline(text(value['title'])).slice(0, TITLE_LIMIT),
    table: inline(text(value['table_name'])),
    ddl: text(value['ddl_statement']).replaceAll('```', '').slice(0, DDL_LIMIT),
    url: /^https:\/\/app\.planetscale\.com\/[\w./?=&#-]+$/.test(url) ? url : '',
  };
}

const FINISHED_RUN_STATES: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'skipped',
]);

export function agentFailuresFromApi(value: unknown): readonly AgentFailure[] {
  const runs =
    isRecord(value) && Array.isArray(value['data']) ? value['data'] : [];
  const newest = new Map<
    string,
    { readonly state: string; readonly at: number; readonly reason: string }
  >();
  for (const run of runs) {
    if (!isRecord(run)) continue;
    const state = text(run['state']);
    if (!FINISHED_RUN_STATES.has(state)) continue;
    const type = text(run['run_type']);
    const at = Date.parse(text(run['created_at'])) || 0;
    const known = newest.get(type);
    if (known === undefined || at > known.at)
      newest.set(type, {
        state,
        at,
        reason: inline(text(run['failure_message'])).slice(0, REASON_LIMIT),
      });
  }
  return [...newest]
    .filter(([, run]) => run.state === 'failed')
    .map(([type, run]) => ({
      runType: /^[a-z_]+$/.test(type) ? type : 'unknown',
      reason: run.reason,
    }));
}

export function agentHealthFromApi(value: unknown): 'healthy' | 'failing' {
  return agentFailuresFromApi(value).length > 0 ? 'failing' : 'healthy';
}

export function namedIndex(recommendation: Recommendation): string | null {
  if (!EXISTING_INDEX_TYPES.has(recommendation.type)) return null;
  return INDEX_DDL.exec(recommendation.ddl)?.[1] ?? null;
}

function isSettled(
  recommendation: Recommendation,
  indexes: readonly LiveIndex[]
): boolean {
  const name = namedIndex(recommendation);
  if (name === null) return false;
  const live = indexes.find((index) => index.name === name);
  return live === undefined || live.retiring;
}

function repairAdvice(recommendation: Recommendation): string {
  const name = namedIndex(recommendation);
  if (name !== null && OWNED_INDEX.test(name))
    return 'The automatic index reconciler owns this index and still wants it. Do not drop it by hand. Find the declared query that asks for it, and remove or correct that query, or fix the planner in `platform/db/db-indexes-shared` and its proofs in `platform/db/db-indexes-formal-harness`.';
  if (name !== null)
    return 'The schema declares this index. If nothing needs it, remove it from its `defineTable` call and add its name to `RETIRED_DECLARED_INDEX_NAMES` in `product/app-shell/app-shell-server/src/reconcile-postgres.ts`. The next release drops it.';
  if (recommendation.type === 'new_index')
    return 'Check that the query behind this is one of ours. If it is, declare it in the workload so the index planner covers it, or fix why the planner skipped it. Do not create the index by hand.';
  return 'Fix the cause in the declared schema or the query. Every change must go through a release, not a manual statement on production.';
}

function recommendationIssue(recommendation: Recommendation): WantedIssue {
  const key = `rec:${String(recommendation.number)}`;
  const kind = recommendation.type.replaceAll('_', ' ');
  const subject =
    namedIndex(recommendation) ?? (recommendation.table || 'the database');
  return {
    key,
    factory: true,
    title: `PlanetScale: ${kind} on ${subject}`,
    body: [
      `<!-- planetscale-insight:${key} -->`,
      '',
      `PlanetScale Insights recommendation #${String(recommendation.number)} is open on production: ${recommendation.title}`,
      ...(recommendation.url === '' ? [] : ['', recommendation.url]),
      ...(recommendation.ddl === ''
        ? []
        : [
            '',
            'Suggested statement:',
            '',
            '```sql',
            recommendation.ddl,
            '```',
          ]),
      '',
      repairAdvice(recommendation),
      '',
      'Open one pull request with a regression test. This issue closes by itself once PlanetScale or the live catalog shows the problem is gone.',
    ].join('\n'),
  };
}

function agentIssue(failures: readonly AgentFailure[]): WantedIssue {
  return {
    key: 'agent:failing',
    factory: false,
    title: 'PlanetScale Insights agent runs are failing',
    body: [
      '<!-- planetscale-insight:agent:failing -->',
      '',
      'The latest PlanetScale Insights agent run of at least one type failed, so that type opens no pull requests. Only a person with access to the PlanetScale dashboard can repair this.',
      ...(failures.length === 0
        ? []
        : [
            '',
            'Failed run types, as PlanetScale reports them:',
            '',
            ...failures.map(
              ({ runType, reason }) =>
                `- \`${runType}\`: ${reason === '' ? 'PlanetScale gave no reason' : reason}`
            ),
          ]),
      '',
      '1. Open the failed run in the PlanetScale dashboard and read its reason.',
      '2. In the database settings, disconnect GitHub and connect it again. Install the PlanetScale GitHub app on the organization that owns this repository, and pick this repository.',
      '3. Start a new run of the type that failed. This issue closes by itself once that type succeeds.',
    ].join('\n'),
  };
}

const ACCESS_ISSUE: WantedIssue = {
  key: 'access:recommendations',
  factory: false,
  title: 'The PlanetScale token cannot read schema recommendations',
  body: [
    '<!-- planetscale-insight:access:recommendations -->',
    '',
    'PlanetScale refused the production service token when this workflow listed schema recommendations, so none can be raised as issues.',
    '',
    'Grant the token `read_database` on the production database in the PlanetScale dashboard. This issue closes by itself after the next successful read.',
  ].join('\n'),
};

function wantedIssues(
  reading: PlanetscaleReading,
  settled: readonly Recommendation[]
): readonly WantedIssue[] {
  const { recommendations } = reading;
  return [
    ...(recommendations === 'denied' ? [ACCESS_ISSUE] : []),
    ...(reading.agent === 'failing'
      ? [agentIssue(reading.agentFailures ?? [])]
      : []),
    ...(recommendations === 'denied' ? [] : recommendations)
      .filter((recommendation) => !settled.includes(recommendation))
      .map(recommendationIssue),
  ];
}

function canClose(key: string, reading: PlanetscaleReading): boolean {
  if (key.startsWith('agent:')) return reading.agent === 'healthy';
  return reading.recommendations !== 'denied';
}

function issueKey(issue: PlanetscaleIssue): string | null {
  return MARKER.exec(issue.body)?.[1] ?? null;
}

function restsAfterClosing(
  item: WantedIssue,
  closed: readonly ClosedPlanetscaleIssue[],
  nowMs: number
): boolean {
  return closed.some(
    (issue) =>
      issueKey(issue) === item.key &&
      (issue.declined || nowMs - issue.closedAtMs < REPAIRED_COOLDOWN_MS)
  );
}

export function planPlanetscaleIssues(input: {
  readonly reading: PlanetscaleReading;
  readonly open: readonly PlanetscaleIssue[];
  readonly closed: readonly ClosedPlanetscaleIssue[];
  readonly nowMs: number;
}): PlanetscaleIssuePlan {
  const { reading, open, closed, nowMs } = input;
  const { recommendations, indexes } = reading;
  const settled =
    recommendations === 'denied'
      ? []
      : recommendations.filter((entry) => isSettled(entry, indexes));
  const wanted = wantedIssues(reading, settled);
  const wantedKeys = new Set(wanted.map((item) => item.key));
  const tracked = open.flatMap((issue) => {
    const key = issueKey(issue);
    return key === null ? [] : [{ key, issue }];
  });
  const close = tracked
    .filter(({ key }) => !wantedKeys.has(key) && canClose(key, reading))
    .map(({ issue }) => issue.number);
  const fresh = wanted.filter(
    (item) =>
      !tracked.some(({ key }) => key === item.key) &&
      !restsAfterClosing(item, closed, nowMs)
  );
  const room = Math.max(
    0,
    MAX_OPEN_PLANETSCALE_ISSUES - (tracked.length - close.length)
  );
  return {
    create: fresh.slice(0, room),
    overflow: fresh.slice(room),
    update: tracked.flatMap(({ key, issue }) => {
      const item = wanted.find((entry) => entry.key === key);
      return item === undefined || item.body.trim() === issue.body.trim()
        ? []
        : [{ number: issue.number, item }];
    }),
    close,
    settled,
  };
}

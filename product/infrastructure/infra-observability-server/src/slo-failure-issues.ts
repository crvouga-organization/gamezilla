import type { WorkItem, WorkItemsDocument } from './alert-work-items';
import { redact } from './alert-work-items';
import { renderWorkItem } from './alert-work-items-render';
import { isRecord } from './json-shape';

export const SLO_FAILURE_LABEL = 'slo-failure';

export const FACTORY_READY_LABEL = 'agent-ready';

export const MAX_OPEN_SLO_ISSUES = 12;

export const RESOLVED_COOLDOWN_MS = 3 * 86_400_000;

export const ACTIVE_ALERT_COOLDOWN_MS = 2 * 3_600_000;

const BODY_LIMIT = 60_000;
const MARKER = /<!-- slo-failure:(\S+) -->/;
const SINCE = /<!-- slo-failure-since:(\S+) -->/;

export type SloIssue = {
  readonly number: number;
  readonly body: string;
  readonly openedAt?: string;
  readonly updatedAt?: string;
  readonly closedAtMs: number | null;
};

export type SloRun = { readonly url: string; readonly sha: string };

export type SloIssuePlan = {
  readonly create: readonly WorkItem[];
  readonly update: readonly {
    readonly issue: SloIssue;
    readonly item: WorkItem;
  }[];
  readonly close: readonly {
    readonly issue: SloIssue;
    readonly repair: SloRepair;
    readonly expiresAtMs: number;
  }[];
  readonly held: readonly SloIssue[];
  readonly recentlyResolved: readonly WorkItem[];
  readonly overflow: readonly WorkItem[];
};

export function sloIssueTitle(item: WorkItem): string {
  return `SLO failing in ${item.environment}: ${item.title}`;
}

export function sloIssueId(body: string): string | null {
  return MARKER.exec(body)?.[1] ?? null;
}

function sinceOf(previous: string | null, now: string): string {
  return (previous === null ? null : SINCE.exec(previous)?.[1]) ?? now;
}

export function formatSloIssue(input: {
  readonly item: WorkItem;
  readonly run: SloRun;
  readonly previous: string | null;
  readonly generatedAt: string;
}): string {
  const { item, run } = input;
  const body = [
    `<!-- slo-failure:${item.id} -->`,
    `<!-- slo-failure-since:${sinceOf(input.previous, input.generatedAt)} -->`,
    '',
    `Production SLO monitoring found a failing objective or alert in **${item.environment}**. Run: ${run.url} (commit \`${run.sha}\`).`,
    '',
    'Find why real traffic is bad, fix the cause in the product on one pull request, and pin it with a regression test. Do not loosen the objective, its target, its window or its alert policy to make it pass. Keep this issue open until Health confirms recovery and independently signed evidence links the failing release to the same regression passing on a verified, deployed repair.',
    '',
    renderWorkItem(item),
  ].join('\n');
  return redact(body).slice(0, BODY_LIMIT);
}

function recentlyClosed(
  closed: readonly SloIssue[],
  item: WorkItem,
  nowMs: number
): boolean {
  const burning = item.checks.some(
    (check) => check.kind === 'alert' && check.noEvidence !== true
  );
  const cooldownMs = burning ? ACTIVE_ALERT_COOLDOWN_MS : RESOLVED_COOLDOWN_MS;
  return closed.some(
    (issue) =>
      sloIssueId(issue.body) === item.id &&
      issue.closedAtMs !== null &&
      nowMs - issue.closedAtMs < cooldownMs
  );
}

function itemPriority(item: WorkItem): number {
  return item.checks.some((check) => check.severity === 'page') ? 0 : 1;
}

const RECOVERY_WINDOW_MS = 15 * 60_000;

function freshRecovery(document: WorkItemsDocument, nowMs: number): boolean {
  const measured = Date.parse(document.generatedAt);
  const age = nowMs - measured;
  return (
    Number.isSafeInteger(measured) &&
    new Date(measured).toISOString() === document.generatedAt &&
    age >= 0 &&
    age <= RECOVERY_WINDOW_MS &&
    !document.items.some((item) =>
      item.checks.some((check) => check.noEvidence === true)
    )
  );
}

type Fields = Readonly<Record<string, unknown>>;

export type SloRepair = {
  readonly issue: number;
  readonly id: string;
  readonly since: string;
  readonly openedAt: string;
  readonly updatedAt: string;
  readonly failedSha: string;
  readonly repairSha: string;
  readonly regression: string;
  readonly digest: string;
  readonly verificationRun: string;
};

type RepairContext = {
  readonly repository: string;
  readonly run: SloRun;
  readonly measuredAt: string;
  readonly workItemsDigest: string;
  readonly commitTime: (sha: string) => number;
  readonly testDigest: (path: string) => string | null;
};

function instant(value: unknown): number {
  if (typeof value !== 'string') return Number.NaN;
  const ms = Date.parse(value);
  return Number.isSafeInteger(ms) && new Date(ms).toISOString() === value
    ? ms
    : Number.NaN;
}

function regressionPair(
  red: Fields,
  green: Fields,
  context: RepairContext
): boolean {
  const { path, digest, name } = red;
  return (
    typeof path === 'string' &&
    /^(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+\.test\.tsx?$/.test(path) &&
    typeof digest === 'string' &&
    /^[0-9a-f]{64}$/.test(digest) &&
    typeof name === 'string' &&
    name.trim().length > 0 &&
    path === green['path'] &&
    digest === green['digest'] &&
    name === green['name'] &&
    context.testDigest(path) === digest
  );
}

type Stages = {
  readonly red: Fields;
  readonly green: Fields;
  readonly verification: Fields;
  readonly deployment: Fields;
};

function verifiedSequence(
  data: Fields,
  stages: Stages,
  context: RepairContext
): boolean {
  const { red, green, verification, deployment } = stages;
  const failure = instant(red['at']);
  const pass = instant(green['at']);
  const gates = instant(verification['at']);
  const deployed = instant(deployment['at']);
  const opened = issueTime(data['openedAt']);
  const updated = issueTime(data['updatedAt']);
  const measured = instant(context.measuredAt);
  const repairSha = data['repairSha'];
  return (
    Math.floor(instant(data['since']) / 1000) * 1000 <= opened &&
    opened <= updated &&
    updated <= measured &&
    Math.max(opened, instant(data['since'])) <= failure &&
    failure < pass &&
    typeof repairSha === 'string' &&
    context.commitTime(repairSha) <= pass &&
    pass <= gates &&
    gates <= deployed &&
    deployed <= measured
  );
}

function issueTime(value: unknown): number {
  return typeof value === 'string'
    ? instant(value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z'))
    : Number.NaN;
}

function verifiedVersions(data: Fields, stages: Stages): boolean {
  const { red, green, verification, deployment } = stages;
  return (
    red['result'] === 'assertion-failure' &&
    red['sha'] === data['failedSha'] &&
    green['result'] === 'success' &&
    green['sha'] === data['repairSha'] &&
    verification['result'] === 'success' &&
    verification['sha'] === data['repairSha'] &&
    deployment['result'] === 'success' &&
    deployment['sha'] === data['repairSha']
  );
}

function readStages(data: Fields, context: RepairContext): Stages | null {
  const { red, green, verification, deployment } = data;
  if (
    !isRecord(red) ||
    !isRecord(green) ||
    !isRecord(verification) ||
    !isRecord(deployment)
  )
    return null;
  const stages = { red, green, verification, deployment };
  if (
    !verifiedSequence(data, stages, context) ||
    !verifiedVersions(data, stages) ||
    !regressionPair(red, green, context)
  )
    return null;
  return stages;
}

function incidentIdentity(data: Fields) {
  const { issue, id, since, openedAt, updatedAt } = data;
  if (
    typeof issue !== 'number' ||
    !Number.isSafeInteger(issue) ||
    issue < 1 ||
    typeof id !== 'string' ||
    typeof since !== 'string' ||
    typeof updatedAt !== 'string' ||
    typeof openedAt !== 'string'
  )
    return null;
  return { issue, id, since, openedAt, updatedAt };
}

function verifiedCommit(data: Fields, context: RepairContext) {
  const { failedSha, repairSha, verification } = data;
  if (!isRecord(verification)) return null;
  const run = verification['run'];
  if (
    typeof failedSha !== 'string' ||
    !/^[0-9a-f]{40}$/.test(failedSha) ||
    repairSha !== context.run.sha ||
    failedSha === repairSha ||
    typeof run !== 'string' ||
    !/^[1-9]\d*$/.test(run) ||
    context.run.url.includes(`/runs/${run}/`)
  )
    return null;
  return { failedSha, repairSha, verificationRun: run };
}

function readRepair(value: unknown, context: RepairContext): SloRepair | null {
  if (!isRecord(value)) return null;
  const incident = incidentIdentity(value);
  const commit = verifiedCommit(value, context);
  if (!incident || !commit) return null;
  const stages = readStages(value, context);
  if (!stages) return null;
  const { path, digest } = stages.red;
  if (typeof path !== 'string' || typeof digest !== 'string') return null;
  return { ...incident, ...commit, regression: path, digest };
}

function repairsForMeasurement(
  payload: unknown,
  context: RepairContext
): readonly unknown[] {
  if (!isRecord(payload)) return [];
  const {
    purpose,
    repository,
    healthRun,
    measuredAt,
    workItemsDigest,
    repairs,
  } = payload;
  if (
    purpose !== 'slo-repair-v1' ||
    repository !== context.repository ||
    healthRun !== context.run.url ||
    measuredAt !== context.measuredAt ||
    workItemsDigest !== context.workItemsDigest ||
    !Array.isArray(repairs) ||
    repairs.length > MAX_OPEN_SLO_ISSUES
  )
    return [];
  return repairs;
}

export function readSignedRepairs(
  payload: unknown,
  context: RepairContext
): readonly SloRepair[] {
  const repairs = repairsForMeasurement(payload, context);
  const accepted: SloRepair[] = [];
  for (const value of repairs) {
    const repair = readRepair(value, context);
    if (
      !repair ||
      accepted.some(
        (other) => other.issue === repair.issue || other.id === repair.id
      )
    )
      return [];
    accepted.push(repair);
  }
  return accepted;
}

function matchingRepair(
  issue: SloIssue,
  repairs: readonly SloRepair[]
): SloRepair | undefined {
  return repairs.find(
    (repair) =>
      repair.issue === issue.number &&
      repair.id === sloIssueId(issue.body) &&
      repair.since === SINCE.exec(issue.body)?.[1] &&
      repair.openedAt === issue.openedAt &&
      repair.updatedAt === issue.updatedAt
  );
}

type SloPlanningInput = {
  readonly repairs?: readonly SloRepair[];
  readonly confirmedRecovery?: boolean;
  readonly document: WorkItemsDocument;
  readonly open: readonly SloIssue[];
  readonly closed: readonly SloIssue[];
  readonly nowMs: number;
};

function planClosures(
  input: SloPlanningInput,
  openById: ReadonlyMap<string, SloIssue>
) {
  const { document, nowMs } = input;
  const failingIds = new Set(document.items.map((item) => item.id));
  const recoverable =
    input.confirmedRecovery === true && freshRecovery(document, nowMs);
  const recovered = (recoverable ? [...openById] : [])
    .filter(([id]) => !failingIds.has(id))
    .filter(([id]) => document.environments.includes(id.split(':')[0] ?? ''))
    .map(([, issue]) => issue);
  const close = recovered.flatMap((issue) => {
    const repair = matchingRepair(issue, input.repairs ?? []);
    if (
      !repair ||
      input.open.filter((other) => sloIssueId(other.body) === repair.id)
        .length !== 1
    )
      return [];
    return [
      {
        issue,
        repair,
        expiresAtMs: Date.parse(document.generatedAt) + RECOVERY_WINDOW_MS,
      },
    ];
  });
  const held = recovered.filter(
    (issue) => !close.some((entry) => entry.issue === issue)
  );
  return { close, held };
}

export function planSloIssues(input: SloPlanningInput): SloIssuePlan {
  const { document, nowMs } = input;
  const tracked = input.open.flatMap((issue) => {
    const id = sloIssueId(issue.body);
    return id === null ? [] : [[id, issue] as const];
  });
  const openById = new Map(tracked);
  const update = document.items.flatMap((item) => {
    const issue = openById.get(item.id);
    return issue === undefined ? [] : [{ issue, item }];
  });
  const fresh = document.items.filter((item) => !openById.has(item.id));
  const recentlyResolved = fresh.filter((item) =>
    recentlyClosed(input.closed, item, nowMs)
  );
  const wanted = fresh
    .filter((item) => !recentlyResolved.includes(item))
    .sort((a, b) => itemPriority(a) - itemPriority(b));
  const { close, held } = planClosures(input, openById);
  const room = Math.max(
    0,
    MAX_OPEN_SLO_ISSUES - (tracked.length - close.length)
  );
  return {
    create: wanted.slice(0, room),
    update,
    close,
    held,
    recentlyResolved,
    overflow: wanted.slice(room),
  };
}

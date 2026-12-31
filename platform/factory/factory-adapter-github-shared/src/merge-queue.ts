import {
  arrayOf,
  type Guard,
  type GuardedType,
  isBoolean,
  isObjectValue,
  isString,
  jsonField,
  objectOf,
} from '@platform/factory-shared/checked-shape';
import type {
  Integration,
  PullRequest,
} from '@platform/factory-shared/merge-plan';
import type {
  MergeAction,
  MergeQueue,
  MergeQueueRead,
} from '@platform/factory-shared/operations-ports';
import { plain } from '@platform/factory-shared/text';
import { Declined, type GitHubApi } from './api';
import type { GitHubConfig } from './github-config';
import { branchItem, issueNumber, repositoryParts } from './naming';

const FIELDS = `state baseRefName
id number title body headRefName headRefOid isDraft mergeable mergeStateStatus isInMergeQueue isMergeQueueEnabled autoMergeRequest{commitHeadline commitBody}
closingIssuesReferences(first:50){totalCount nodes{number repository{nameWithOwner} labels(first:100){totalCount nodes{name}}}}
labels(first:100){totalCount nodes{name}}
history:commits(last:30){nodes{commit{committedDate messageHeadline}}}
tip:commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){totalCount nodes{
... on CheckRun{name conclusion startedAt checkSuite{workflowRun{workflow{name}}}}
... on StatusContext{context state createdAt}}}}}}}
`;
const PAGE = `query($owner:String!,$name:String!,$after:String,$base:String!){repository(owner:$owner,name:$name){
pullRequests(states:OPEN,baseRefName:$base,first:10,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){pageInfo{endCursor hasNextPage} nodes{${FIELDS}}}}}`;
const ONE = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
pullRequest(number:$number){${FIELDS}}}}`;
const ENABLE = `mutation($id:ID!,$head:GitObjectID!){
enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH}){
pullRequest{number}}}`;
const MERGE = `mutation($id:ID!,$head:GitObjectID!){
mergePullRequest(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH}){
pullRequest{number}}}`;

type JsonRecord = Readonly<Record<string, unknown>>;

const PAGES = 20;
const UNKNOWN_SHAPE = 'GitHub returned pull requests in an unknown shape.';
const FAILED = new Set([
  'ACTION_REQUIRED',
  'CANCELLED',
  'ERROR',
  'FAILURE',
  'STARTUP_FAILURE',
  'TIMED_OUT',
]);
const READY = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);
const trunkMerge = (trunk: string, headline: string): boolean =>
  headline.startsWith(`Merge branch '${trunk}'`) ||
  headline.startsWith(`Merge remote-tracking branch 'origin/${trunk}'`);
const DIRECTIVE =
  /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+))?(?:#|\/issues\/)(\d+)\b/gi;

const isNumber: Guard<number> = (value): value is number =>
  typeof value === 'number';
const isLabel: Guard<string> = (value): value is string =>
  typeof value === 'string' && value.length > 0;
const isResult: Guard<string | null> = (value): value is string | null =>
  value === null || typeof value === 'string';
const isRow = objectOf({
  id: isString,
  number: isNumber,
  title: isString,
  branch: isString,
  head: isString,
  draft: isBoolean,
  autoMerge: isBoolean,
  mergeable: isString,
  mergeState: isString,
  labels: arrayOf(isLabel),
  checks: arrayOf(
    objectOf({ name: isString, startedAt: isString, result: isResult })
  ),
  commits: arrayOf(objectOf({ at: isString, headline: isString })),
});
type Row = GuardedType<typeof isRow>;
type Mode = 'direct' | 'queue' | 'queued';

const step = (value: unknown, key: string): unknown =>
  Array.isArray(value) ? value[Number(key)] : jsonField(value, key);
const path = (value: unknown, ...keys: readonly string[]): unknown =>
  keys.reduce(step, value);

function statusOf(node: unknown): JsonRecord {
  const state = jsonField(node, 'state');
  return {
    name: jsonField(node, 'context'),
    result: state === 'PENDING' || state === 'EXPECTED' ? null : state,
  };
}

function runOf(node: unknown): JsonRecord {
  const name = jsonField(node, 'name');
  const workflow = path(node, 'checkSuite', 'workflowRun', 'workflow', 'name');
  return {
    name: name ? `${workflow ?? ''}/${name}` : null,
    result: jsonField(node, 'conclusion') ?? null,
  };
}

function checkOf(node: unknown): JsonRecord {
  return {
    ...(jsonField(node, 'context') ? statusOf(node) : runOf(node)),
    startedAt:
      jsonField(node, 'startedAt') ?? jsonField(node, 'createdAt') ?? '',
  };
}

function shape(node: unknown): JsonRecord {
  const labels = path(node, 'labels', 'nodes');
  const contexts = jsonField(
    path(node, 'tip', 'nodes', '0', 'commit', 'statusCheckRollup'),
    'contexts'
  );
  const checks = jsonField(contexts, 'nodes');
  const history = path(node, 'history', 'nodes');
  const auto = jsonField(node, 'autoMergeRequest') ?? null;
  return {
    id: jsonField(node, 'id'),
    number: jsonField(node, 'number'),
    title: jsonField(node, 'title'),
    body: jsonField(node, 'body'),
    autoMergeRequest: auto,
    closingIssuesReferences: jsonField(node, 'closingIssuesReferences'),
    labelCount: path(node, 'labels', 'totalCount'),
    checkCount: jsonField(contexts, 'totalCount') ?? null,
    branch: jsonField(node, 'headRefName'),
    head: jsonField(node, 'headRefOid'),
    draft: jsonField(node, 'isDraft'),
    autoMerge: auto !== null,
    mergeable: jsonField(node, 'mergeable'),
    mergeState: jsonField(node, 'mergeStateStatus'),
    queued: jsonField(node, 'isInMergeQueue') === true,
    queues: jsonField(node, 'isMergeQueueEnabled') === true,
    labels: Array.isArray(labels)
      ? labels.map((label) => jsonField(label, 'name'))
      : null,
    commits: (Array.isArray(history) ? history : []).map((entry) => ({
      at: path(entry, 'commit', 'committedDate'),
      headline: path(entry, 'commit', 'messageHeadline'),
    })),
    checks: Array.isArray(checks) ? checks.map(checkOf) : null,
  };
}

function complete(connection: unknown): readonly unknown[] {
  const nodes = jsonField(connection, 'nodes');
  if (
    !Array.isArray(nodes) ||
    nodes.length !== jsonField(connection, 'totalCount')
  )
    throw new Error('Incomplete issue metadata');
  return nodes;
}

function checkLabels(labels: readonly unknown[], keepsOpen: string): void {
  for (const label of labels) {
    const name = jsonField(label, 'name');
    if (typeof name !== 'string' || !name)
      throw new Error('Invalid issue label');
    if (name.toLowerCase() === keepsOpen)
      throw new Error(`Closing an issue labeled ${keepsOpen}`);
  }
}

function linkedIssues(
  connection: unknown,
  local: string,
  keepsOpen: string
): Set<number> {
  const checkedIssues = new Set<number>();
  for (const issue of complete(connection)) {
    const name = path(issue, 'repository', 'nameWithOwner');
    const number = jsonField(issue, 'number');
    if (
      typeof name !== 'string' ||
      !name ||
      typeof number !== 'number' ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      throw new Error('Invalid issue');
    checkLabels(complete(jsonField(issue, 'labels')), keepsOpen);
    if (name.toLowerCase() === local) checkedIssues.add(number);
  }
  return checkedIssues;
}

function closingIds(message: string, local: string): readonly number[] {
  const ids: number[] = [];
  for (const [, project, number] of message.matchAll(DIRECTIVE)) {
    if (project && project.toLowerCase() !== local) continue;
    const id = Number(number);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error('Invalid closing reference');
    ids.push(id);
  }
  return ids;
}

function closingTargets(
  messages: readonly unknown[],
  local: string,
  known: ReadonlySet<number>
): ReadonlySet<number> {
  const targets = new Set<number>();
  for (const message of messages) {
    if (message === null) continue;
    if (typeof message !== 'string') throw new Error('Missing squash metadata');
    for (const id of closingIds(message, local))
      if (!known.has(id)) targets.add(id);
  }
  if (targets.size > 50) throw new Error('Too many closing references');
  return targets;
}

function overrides(autoMerge: boolean, auto: unknown): readonly unknown[] {
  if (autoMerge !== (auto !== null) || (auto !== null && !isObjectValue(auto)))
    throw new Error('Invalid auto-merge metadata');
  return auto === null
    ? []
    : [jsonField(auto, 'commitHeadline'), jsonField(auto, 'commitBody')];
}

function shaped(row: JsonRecord): Row {
  const valid = isRow(row) ? row : undefined;
  if (
    valid === undefined ||
    !valid.id ||
    !valid.head ||
    !Number.isSafeInteger(valid.number) ||
    valid.number < 1 ||
    valid.labels.length !== row['labelCount'] ||
    valid.checks.length !== row['checkCount'] ||
    typeof row['body'] !== 'string'
  )
    throw new Error('Incomplete PR metadata');
  return valid;
}

type Scope = {
  readonly api: GitHubApi;
  readonly repository: string;
  readonly config: GitHubConfig;
};

async function validated(row: JsonRecord, scope: Scope): Promise<Row> {
  const { api, repository, config } = scope;
  const keepsOpen = config.labels.keepsOpen.toLowerCase();
  const valid = shaped(row);
  const local = repository.toLowerCase();
  const known = linkedIssues(row['closingIssuesReferences'], local, keepsOpen);
  const messages = [
    valid.title,
    row['body'],
    ...overrides(valid.autoMerge, row['autoMergeRequest']),
  ];
  for (const id of closingTargets(messages, local, known))
    checkLabels(
      await api.pages(`repos/${local}/issues/${id}/labels`),
      keepsOpen
    );
  return valid;
}

function integration(row: Row): Integration {
  if (row.mergeable === 'CONFLICTING' || row.mergeState === 'DIRTY')
    return 'conflict';
  if ([row.mergeable, row.mergeState].includes('UNKNOWN')) return 'unknown';
  if (row.mergeState === 'BEHIND') return 'behind';
  return READY.has(row.mergeState) ? 'clean' : 'blocked';
}

function checkState(result: string | null): 'passed' | 'failed' | 'running' {
  if (result === null) return 'running';
  return FAILED.has(result) ? 'failed' : 'passed';
}

function toRequest(row: Row, config: GitHubConfig): PullRequest {
  const item = branchItem(config.branchPrefix, row.branch);
  return {
    ...(item === undefined ? {} : { item }),
    id: String(row.number),
    handle: row.id,
    title: row.title,
    branch: row.branch,
    head: row.head,
    author: row.branch.startsWith(config.branchPrefix) ? 'factory' : 'person',
    draft: row.draft,
    autoMerge: row.autoMerge,
    held: row.labels.some(
      (label) => label.toLowerCase() === config.labels.held.toLowerCase()
    ),
    integration: integration(row),
    checks: row.checks.map(({ name, result, startedAt }) => ({
      name,
      startedAt,
      state: checkState(result),
    })),
    commits: row.commits.map(({ at, headline }) => ({
      at,
      fromTrunk: trunkMerge(config.trunk, headline),
    })),
  };
}

function excluded(
  row: JsonRecord,
  error: unknown,
  config: GitHubConfig
): PullRequest {
  const labels = row['labels'];
  const uncertainHold =
    !Array.isArray(labels) ||
    labels.length !== row['labelCount'] ||
    !labels.every(isLabel);
  const visible = { ...row, checks: [], labels: uncertainHold ? [] : labels };
  if (!isRow(visible)) throw error;
  return { ...toRequest(visible, config), uncertainHold, excluded: true };
}

function modeOf(row: JsonRecord): Mode {
  if (row['queued'] === true) return 'queued';
  return row['queues'] === true ? 'queue' : 'direct';
}

function rowsOf(
  data: unknown,
  single: boolean,
  trunk: string
): readonly unknown[] {
  const repository = jsonField(data, 'repository');
  const nodes = single
    ? [jsonField(repository, 'pullRequest')]
    : path(repository, 'pullRequests', 'nodes');
  if (!isObjectValue(repository) || !Array.isArray(nodes))
    throw new Error(UNKNOWN_SHAPE);
  return nodes.filter(
    (node) =>
      jsonField(node, 'state') === 'OPEN' &&
      jsonField(node, 'baseRefName') === trunk
  );
}

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function attempt(
  action: () => Promise<unknown>,
  final: (error: unknown) => boolean = () => false
): Promise<MergeAction> {
  try {
    await action();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: said(error), final: final(error) };
  }
}

type Target = ReturnType<typeof repositoryParts>;

async function openRows(
  api: GitHubApi,
  target: Target,
  trunk: string
): Promise<readonly unknown[]> {
  const nodes: unknown[] = [];
  let after: string | null = null;
  for (let page = 0; page < PAGES; page += 1) {
    const data = await api.graphql(PAGE, { ...target, after, base: trunk });
    nodes.push(...rowsOf(data, false, trunk));
    const info = path(data, 'repository', 'pullRequests', 'pageInfo');
    const cursor = jsonField(info, 'endCursor');
    after =
      jsonField(info, 'hasNextPage') === true && typeof cursor === 'string'
        ? cursor
        : null;
    if (after === null) return nodes;
  }
  throw new Error('Too many open pull requests to read');
}

function reader(scope: Scope, modes: Map<string, Mode>) {
  return async (nodes: readonly unknown[]): Promise<MergeQueueRead> => {
    const requests: PullRequest[] = [];
    const errors: string[] = [];
    for (const row of nodes.map(shape)) {
      if (typeof row['number'] !== 'number') throw new Error(UNKNOWN_SHAPE);
      try {
        const valid = await validated(row, scope);
        modes.set(valid.id, modeOf(row));
        requests.push(toRequest(valid, scope.config));
      } catch (error) {
        requests.push(excluded(row, error, scope.config));
        errors.push(`#${row['number']}: ${String(error)}`);
      }
    }
    return { requests, errors };
  };
}

export function mergeQueue(
  api: GitHubApi,
  repository: string,
  config: GitHubConfig
): MergeQueue {
  const target = repositoryParts(repository);
  const modes = new Map<string, Mode>();
  const { trunk } = config;
  const parse = reader({ api, repository, config }, modes);
  const enable = (request: PullRequest) =>
    api.graphql(ENABLE, { id: request.handle, head: request.head });
  return {
    open: async () => parse(await openRows(api, target, trunk)),
    async refresh(id) {
      const variables = { ...target, number: issueNumber(id) };
      return parse(rowsOf(await api.graphql(ONE, variables), true, trunk));
    },
    merge: (request) =>
      attempt(async () => {
        const mode = modes.get(request.handle) ?? 'queue';
        if (mode === 'queued') return;
        if (mode === 'queue') await enable(request);
        else
          await api.graphql(MERGE, { id: request.handle, head: request.head });
      }),
    update: (request) =>
      attempt(
        () =>
          api.rest(
            'PUT',
            `repos/${repository}/pulls/${issueNumber(request.id)}/update-branch`,
            { expected_head_sha: request.head }
          ),
        (error) => error instanceof Declined && error.status === 422
      ),
    enableAutoMerge: (request) => attempt(() => enable(request)),
    close: (request, note) =>
      attempt(async () => {
        const number = issueNumber(request.id);
        await api.rest(
          'POST',
          `repos/${repository}/issues/${number}/comments`,
          {
            body: `${plain(note).replaceAll('@', '')}\n\nThe software factory closed this pull request.`,
          }
        );
        await api.rest('PATCH', `repos/${repository}/pulls/${number}`, {
          state: 'closed',
        });
      }),
  };
}

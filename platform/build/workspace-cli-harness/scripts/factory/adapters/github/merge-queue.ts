import {
  arrayOf,
  type Guard,
  type GuardedType,
  isBoolean,
  isString,
  objectOf,
} from '../../../checked-shape';
import { isJsonRecord, type JsonRecord, jsonField } from '../../../json-fields';
import type { Integration, PullRequest } from '../../domain/merge-queue';
import type {
  MergeAction,
  MergeQueue,
  MergeQueueRead,
} from '../../ports/operations';
import { Declined, type GitHubApi } from './api';
import { HELD_LABEL, OBJECTIVE_LABEL } from './labels';
import { FACTORY_BRANCH, issueNumber, repositoryParts, TRUNK } from './naming';

const FIELDS = `state baseRefName
id number title body headRefName headRefOid isDraft mergeable mergeStateStatus isInMergeQueue isMergeQueueEnabled autoMergeRequest{commitHeadline commitBody}
closingIssuesReferences(first:50){totalCount nodes{number repository{nameWithOwner} labels(first:100){totalCount nodes{name}}}}
labels(first:100){totalCount nodes{name}}
history:commits(last:30){nodes{commit{committedDate messageHeadline}}}
tip:commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){totalCount nodes{
... on CheckRun{name conclusion startedAt checkSuite{workflowRun{workflow{name}}}}
... on StatusContext{context state createdAt}}}}}}}
`;
const PAGE = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
pullRequests(states:OPEN,baseRefName:"${TRUNK}",first:10,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){pageInfo{endCursor hasNextPage} nodes{${FIELDS}}}}}`;
const ONE = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
pullRequest(number:$number){${FIELDS}}}}`;
const ENABLE = `mutation($id:ID!,$head:GitObjectID!){
enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH}){
pullRequest{number}}}`;
const MERGE = `mutation($id:ID!,$head:GitObjectID!){
mergePullRequest(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH}){
pullRequest{number}}}`;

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
const MAIN_MERGE =
  /^Merge (?:branch 'main'|remote-tracking branch 'origin\/main')/;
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

function checkLabels(labels: readonly unknown[]): void {
  for (const label of labels) {
    const name = jsonField(label, 'name');
    if (typeof name !== 'string' || !name)
      throw new Error('Invalid issue label');
    if (name.toLowerCase() === OBJECTIVE_LABEL)
      throw new Error('Closing an SLO incident');
  }
}

function linkedIssues(connection: unknown, local: string): Set<number> {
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
    checkLabels(complete(jsonField(issue, 'labels')));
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
  if (autoMerge !== (auto !== null) || (auto !== null && !isJsonRecord(auto)))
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

async function validated(
  row: JsonRecord,
  repository: string,
  api: GitHubApi
): Promise<Row> {
  const valid = shaped(row);
  const local = repository.toLowerCase();
  const known = linkedIssues(row['closingIssuesReferences'], local);
  const messages = [
    valid.title,
    row['body'],
    ...overrides(valid.autoMerge, row['autoMergeRequest']),
  ];
  for (const id of closingTargets(messages, local, known))
    checkLabels(await api.pages(`repos/${local}/issues/${id}/labels`));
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

function toRequest(row: Row): PullRequest {
  return {
    id: String(row.number),
    handle: row.id,
    title: row.title,
    branch: row.branch,
    head: row.head,
    author: row.branch.startsWith(FACTORY_BRANCH) ? 'factory' : 'person',
    draft: row.draft,
    autoMerge: row.autoMerge,
    held: row.labels.some((label) => label.toLowerCase() === HELD_LABEL),
    integration: integration(row),
    checks: row.checks.map(({ name, result, startedAt }) => ({
      name,
      startedAt,
      state: checkState(result),
    })),
    commits: row.commits.map(({ at, headline }) => ({
      at,
      fromTrunk: MAIN_MERGE.test(headline),
    })),
  };
}

function excluded(row: JsonRecord, error: unknown): PullRequest {
  const labels = row['labels'];
  const uncertainHold =
    !Array.isArray(labels) ||
    labels.length !== row['labelCount'] ||
    !labels.every(isLabel);
  const visible = { ...row, checks: [], labels: uncertainHold ? [] : labels };
  if (!isRow(visible)) throw error;
  return { ...toRequest(visible), uncertainHold, excluded: true };
}

function modeOf(row: JsonRecord): Mode {
  if (row['queued'] === true) return 'queued';
  return row['queues'] === true ? 'queue' : 'direct';
}

function rowsOf(data: unknown, single: boolean): readonly unknown[] {
  const repository = jsonField(data, 'repository');
  const nodes = single
    ? [jsonField(repository, 'pullRequest')]
    : path(repository, 'pullRequests', 'nodes');
  if (!isJsonRecord(repository) || !Array.isArray(nodes))
    throw new Error(UNKNOWN_SHAPE);
  return nodes.filter(
    (node) =>
      jsonField(node, 'state') === 'OPEN' &&
      jsonField(node, 'baseRefName') === TRUNK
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
  target: Target
): Promise<readonly unknown[]> {
  const nodes: unknown[] = [];
  let after: string | null = null;
  for (let page = 0; page < PAGES; page += 1) {
    const data = await api.graphql(PAGE, { ...target, after });
    nodes.push(...rowsOf(data, false));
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

function reader(api: GitHubApi, repository: string, modes: Map<string, Mode>) {
  return async (nodes: readonly unknown[]): Promise<MergeQueueRead> => {
    const requests: PullRequest[] = [];
    const errors: string[] = [];
    for (const row of nodes.map(shape)) {
      if (typeof row['number'] !== 'number') throw new Error(UNKNOWN_SHAPE);
      try {
        const valid = await validated(row, repository, api);
        modes.set(valid.id, modeOf(row));
        requests.push(toRequest(valid));
      } catch (error) {
        requests.push(excluded(row, error));
        errors.push(`#${row['number']}: ${String(error)}`);
      }
    }
    return { requests, errors };
  };
}

export function mergeQueue(api: GitHubApi, repository: string): MergeQueue {
  const target = repositoryParts(repository);
  const modes = new Map<string, Mode>();
  const parse = reader(api, repository, modes);
  const enable = (request: PullRequest) =>
    api.graphql(ENABLE, { id: request.handle, head: request.head });
  return {
    open: async () => parse(await openRows(api, target)),
    async refresh(id) {
      const variables = { ...target, number: issueNumber(id) };
      return parse(rowsOf(await api.graphql(ONE, variables), true));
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
  };
}

// @io-wall-ok process
import { execFileSync } from 'node:child_process';

type Row = Readonly<Record<string, unknown>>;

function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Incomplete factory snapshot');
  return Object.fromEntries(Object.entries(value));
}

function string(value: unknown) {
  if (typeof value !== 'string') throw new Error('Missing factory field');
  return value;
}

function nodes(value: unknown) {
  const connection = row(value);
  const items = connection['nodes'];
  if (!Array.isArray(items) || items.length !== connection['totalCount'])
    throw new Error('Truncated factory snapshot');
  return items.map(row);
}

function item(data: Row) {
  const number = data['number'];
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1)
    throw new Error('Invalid issue or PR number');
  const labels = nodes(data['labels']).map((label) =>
    string(label['name']).toLowerCase()
  );
  return { number, labels, data };
}

function allowed(data: Row, labels: readonly string[]) {
  return (
    data['isDraft'] === false &&
    data['isCrossRepository'] === false &&
    data['baseRefName'] === 'main' &&
    !labels.includes('do-not-merge')
  );
}

function scopeOnly(checks: unknown) {
  const contexts = row(checks)['contexts'];
  if (!contexts) return false;
  const list = row(contexts)['nodes'];
  if (!Array.isArray(list) || list.length !== row(contexts)['totalCount'])
    return false;
  const blocking = list
    .map(row)
    .filter(
      (c) =>
        c['state'] !== 'SUCCESS' &&
        !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(String(c['conclusion']))
    );
  return (
    blocking.length === 1 &&
    blocking[0]?.['name'] === 'factory-scope' &&
    blocking[0]?.['conclusion'] === 'FAILURE'
  );
}

function headChecks(data: Row, head: string) {
  const ref = data['headRef'];
  const rollup = ref === null ? {} : row(row(ref)['target']);
  const current = rollup['oid'] === head;
  const checks = current ? rollup['statusCheckRollup'] : null;
  const result = checks === null ? 'EXPECTED' : string(row(checks)['state']);
  return { current, checks, result };
}

function pull(data: Row) {
  const { number, labels } = item(data);
  const head = string(data['headRefOid']);
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Missing head SHA');
  const state = string(data['mergeStateStatus']);
  const { current, checks, result } = headChecks(data, head);
  const armed =
    data['autoMergeRequest'] !== null &&
    row(data['autoMergeRequest'])['mergeMethod'] === 'SQUASH';
  const eligible = current && allowed(data, labels);
  const failed = result === 'FAILURE' || result === 'ERROR';
  const clean = result === 'SUCCESS' && data['mergeable'] === 'MERGEABLE';
  const refresh = failed && state === 'BEHIND' && scopeOnly(checks);
  return { number, head, armed, eligible, failed, clean, state, refresh };
}

const priority = ['ci-failure', 'slo-failure', 'bug-report', 'bug'];
const excluded = new Set([
  'do-not-merge',
  'wontfix',
  'duplicate',
  'invalid',
  'question',
  'factory-report',
  'triage',
]);

function issue({ number, labels, data }: ReturnType<typeof item>) {
  const rank = priority.findIndex((label) => labels.includes(label));
  const title = string(data['title']);
  const route = labels.includes('has-visuals')
    ? 'visual'
    : rank === 0 || rank === 1 || labels.includes('security-alert')
      ? 'diagnosis'
      : 'standard';
  return { number, title, route, priority: rank < 0 ? priority.length : rank };
}

function linkedIssues(pr: Row) {
  const ids = new Set<number>();
  if (pr['isCrossRepository'] !== false || pr['baseRefName'] !== 'main')
    return ids;
  for (const ref of nodes(pr['closingIssuesReferences'])) {
    if (
      string(row(ref['repository'])['nameWithOwner']) ===
      string(row(pr['repository'])['nameWithOwner'])
    )
      ids.add(Number(ref['number']));
  }
  const branch = /(?:^|\/)(?:fix-)?issue-(\d+)\b/.exec(
    string(pr['headRefName'])
  );
  if (branch) ids.add(Number(branch[1]));
  return ids;
}

function queue(repo: Row) {
  const open = nodes(repo['issues'])
    .map(item)
    .filter((i) => !i.labels.some((label) => excluded.has(label)))
    .map(issue)
    .sort((a, b) => a.priority - b.priority || a.number - b.number);
  const order = new Map(open.map((entry, index) => [entry.number, index]));
  const covered = new Set<number>();
  const raw = nodes(repo['pullRequests']);
  const pulls = raw
    .map((data) => {
      let rank = open.length;
      for (const id of linkedIssues(data)) {
        covered.add(id);
        rank = Math.min(rank, order.get(id) ?? open.length);
      }
      return { ...pull(data), rank };
    })
    .sort((a, b) => a.rank - b.rank || a.number - b.number);
  const releaseIncident = open.some(
    (i) =>
      i.priority === priority.indexOf('ci-failure') &&
      i.title === 'Release is failing on main'
  );
  return {
    raw,
    pulls,
    releaseIncident,
    issues: open.filter((i) => !covered.has(i.number)),
  };
}

function factoryPlan(repo: Row) {
  const { raw, pulls, issues, releaseIncident } = queue(repo);
  const eligible = pulls.filter((p) => p.eligible);
  const ready = eligible.find((p) => p.clean && p.state === 'CLEAN' && p.armed);
  const next = eligible.find(
    (p) => (p.clean || p.refresh) && p.armed && p.state === 'BEHIND'
  );
  const active = raw.filter((p) => p['isDraft'] !== true).length;
  return {
    paused: false,
    releaseIncident,
    open: active,
    issues,
    repair: eligible.filter(
      (p) => (p.failed && !p.refresh) || p.state === 'DIRTY' || !p.armed
    ),
    merge: ready,
    update: ready ? undefined : next,
  };
}

const query = `query($owner:String!, $name:String!, $issueCursor:String, $prCursor:String, $issues:Boolean!, $pulls:Boolean!) {
  repository(owner:$owner,name:$name) {
    pause:issues(first:1,states:OPEN,labels:["factory-paused"]) { totalCount }
    issues(first:100,states:OPEN,after:$issueCursor) @include(if:$issues) { pageInfo { hasNextPage endCursor } totalCount nodes {
      number title labels(first:100) { totalCount nodes { name } }
    }}
    pullRequests(first:100,states:OPEN,after:$prCursor) @include(if:$pulls) { pageInfo { hasNextPage endCursor } totalCount nodes {
      number headRefName headRefOid baseRefName isDraft isCrossRepository mergeable mergeStateStatus
      repository { nameWithOwner }
      autoMergeRequest { mergeMethod }
      labels(first:100) { totalCount nodes { name } }
      closingIssuesReferences(first:100) { totalCount nodes { number repository { nameWithOwner } } }
      headRef { target { oid ... on Commit { statusCheckRollup { state contexts(first:100) { totalCount nodes { ... on CheckRun { name conclusion } ... on StatusContext { state } } } } } } }
    }}
  }
}`;

function collect(value: unknown, previous: readonly Row[]) {
  const connection = row(value);
  const batch = connection['nodes'];
  if (!Array.isArray(batch)) throw new Error('Missing page');
  const items = previous.concat(batch.map(row));
  const info = row(connection['pageInfo']);
  const cursor =
    info['hasNextPage'] === false ? null : string(info['endCursor']);
  if (new Set(items.map((i) => i['number'])).size !== items.length)
    throw new Error('Duplicate GitHub item');
  return { nodes: items, totalCount: connection['totalCount'], cursor };
}

type Page = ReturnType<typeof collect> | undefined;
function pageFields(issues: Page, pulls: Page) {
  const fields = [
    '-F',
    'issues=' + String(issues?.cursor !== null),
    '-F',
    'pulls=' + String(pulls?.cursor !== null),
  ];
  if (issues?.cursor) fields.push('-f', 'issueCursor=' + issues.cursor);
  if (pulls?.cursor) fields.push('-f', 'prCursor=' + pulls.cursor);
  return fields;
}

export function readPlan(read: (fields: string[]) => unknown) {
  let issues: Page;
  let pulls: Page;
  for (let page = 0; page < 10; page++) {
    const fields = pageFields(issues, pulls);
    const response = row(read(fields));
    if (response['errors']) throw new Error('Partial GitHub response');
    const repo = row(row(response['data'])['repository']);
    if (row(repo['pause'])['totalCount'] !== 0) return { paused: true };
    if (issues?.cursor !== null)
      issues = collect(repo['issues'], issues?.nodes ?? []);
    if (pulls?.cursor !== null)
      pulls = collect(repo['pullRequests'], pulls?.nodes ?? []);
    if (issues?.cursor === null && pulls?.cursor === null)
      return factoryPlan({ issues, pullRequests: pulls });
  }
  throw new Error('Factory page budget exceeded');
}

if (import.meta.main) {
  const repo = process.argv[2] ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Expected owner/repo');
  const [owner, name] = repo.split('/');
  const plan = readPlan((fields) =>
    JSON.parse(
      execFileSync(
        'gh',
        [
          'api',
          'graphql',
          '-f',
          `query=${query}`,
          '-f',
          `owner=${owner}`,
          '-f',
          `name=${name}`,
          ...fields,
        ],
        { encoding: 'utf8', timeout: 30000 }
      )
    )
  );
  process.stdout.write(JSON.stringify(plan) + '\n');
}

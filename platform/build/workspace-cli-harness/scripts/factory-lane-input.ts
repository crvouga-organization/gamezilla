export type LaneCheck = {
  readonly name: string;
  readonly result: string | null;
  readonly startedAt: string;
};

export type LanePull = {
  readonly number: number;
  readonly id: string;
  readonly excluded?: boolean;
  readonly uncertainHold?: boolean;
  readonly title: string;
  readonly branch: string;
  readonly head: string;
  readonly draft: boolean;
  readonly armed: boolean;
  readonly mergeable: string;
  readonly mergeState: string;
  readonly labels: readonly string[];
  readonly checks: readonly LaneCheck[];
  readonly commits: readonly {
    readonly at: string;
    readonly headline: string;
  }[];
};

export type Gh = (args: readonly string[]) => {
  readonly ok: boolean;
  readonly text: string;
};

const FIELDS = `state baseRefName
id number title body headRefName headRefOid isDraft mergeable mergeStateStatus autoMergeRequest{commitHeadline commitBody}
closingIssuesReferences(first:50){totalCount nodes{number repository{nameWithOwner} labels(first:100){totalCount nodes{name}}}}
labels(first:100){totalCount nodes{name}}
history:commits(last:30){nodes{commit{committedDate messageHeadline}}}
tip:commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){totalCount nodes{
... on CheckRun{name conclusion startedAt checkSuite{workflowRun{workflow{name}}}}
... on StatusContext{context state createdAt}}}}}}}
`;
const PAUSE =
  'pauses:issues(states:OPEN,labels:["factory-paused"],first:1){totalCount}';
const PAGES = 20;
const QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){${PAUSE}
pullRequests(states:OPEN,baseRefName:"main",first:10,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){pageInfo{endCursor hasNextPage} nodes{${FIELDS}}}}}`;
const REFRESH = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){${PAUSE}
pullRequest(number:$number){${FIELDS}}}}`;

const SHAPE = `.data.repository | {pauseCount:.pauses.totalCount,next:(.pullRequests.pageInfo | if .hasNextPage then .endCursor else null end),pulls:[ (.pullRequests.nodes // [.pullRequest])[] | select(.state=="OPEN" and .baseRefName=="main") | {
id, number, title, body, autoMergeRequest, closingIssuesReferences,
labelCount: .labels.totalCount, checkCount: .tip.nodes[0].commit.statusCheckRollup.contexts.totalCount,
branch: .headRefName, head: .headRefOid, draft: .isDraft,
armed: (.autoMergeRequest != null), mergeable, mergeState: .mergeStateStatus,
labels: (if (.labels.nodes | type) == "array" then [.labels.nodes[].name] else null end),
commits: [.history.nodes[]?.commit | {at: .committedDate, headline: .messageHeadline}],
checks: (.tip.nodes[0].commit.statusCheckRollup.contexts.nodes | if type == "array" then [.[] | {
name: (if .context then .context elif .name then "\\(.checkSuite.workflowRun.workflow.name // "")/\\(.name)" else null end),
result: (if .context then (if .state == "PENDING" or .state == "EXPECTED" then null else .state end) else .conclusion end),
startedAt: (.startedAt // .createdAt // "")}] else null end)}]}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasTypes(
  value: unknown,
  types: Readonly<Record<string, string>>
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.entries(types).every(([key, type]) => typeof value[key] === type)
  );
}

function isListOf(value: unknown, item: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(item);
}

function isCheck(value: unknown): boolean {
  return (
    hasTypes(value, { name: 'string', startedAt: 'string' }) &&
    (value['result'] === null || typeof value['result'] === 'string')
  );
}

function isLanePull(
  value: unknown
): value is LanePull & Record<string, unknown> {
  return (
    hasTypes(value, {
      id: 'string',
      number: 'number',
      title: 'string',
      branch: 'string',
      head: 'string',
      draft: 'boolean',
      armed: 'boolean',
      mergeable: 'string',
      mergeState: 'string',
    }) &&
    isListOf(
      value['labels'],
      (label) => typeof label === 'string' && label.length > 0
    ) &&
    isListOf(value['checks'], isCheck) &&
    isListOf(value['commits'], (commit) =>
      hasTypes(commit, { at: 'string', headline: 'string' })
    )
  );
}

function complete(connection: unknown): unknown[] {
  if (
    !isRecord(connection) ||
    !Array.isArray(connection['nodes']) ||
    connection['nodes'].length !== connection['totalCount']
  )
    throw new Error('Incomplete issue metadata');
  return connection['nodes'];
}

function checkLabels(labels: unknown[]) {
  for (const label of labels) {
    if (!hasTypes(label, { name: 'string' }) || !label['name'])
      throw new Error('Invalid issue label');
    if (String(label['name']).toLowerCase() === 'slo-failure')
      throw new Error('Closing an SLO incident');
  }
}

function linkedIssues(connection: unknown, local: string) {
  const checked = new Set<number>();
  for (const issue of complete(connection)) {
    if (!isRecord(issue) || !isRecord(issue['repository']))
      throw new Error('Invalid issue');
    const name = issue['repository']['nameWithOwner'];
    const number = issue['number'];
    if (
      typeof name !== 'string' ||
      !name ||
      typeof number !== 'number' ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      throw new Error('Invalid issue');
    checkLabels(complete(issue['labels']));
    if (name.toLowerCase() === local) checked.add(number);
  }
  return checked;
}

function checkMessages(
  messages: unknown[],
  local: string,
  checked: Set<number>,
  gh: Gh
) {
  const targets = new Set<number>();
  for (const message of messages) {
    if (message === null) continue;
    if (typeof message !== 'string') throw new Error('Missing squash metadata');
    addTargets(message, local, checked, targets);
  }
  if (targets.size > 50) throw new Error('Too many closing references');
  for (const id of targets) checkTarget(local, id, gh);
}

function addTargets(
  message: string,
  local: string,
  checked: Set<number>,
  targets: Set<number>
) {
  const directive =
    /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+))?(?:#|\/issues\/)(\d+)\b/gi;
  for (const [, project, number] of message.matchAll(directive)) {
    if (project && project.toLowerCase() !== local) continue;
    const id = Number(number);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error('Invalid closing reference');
    if (!checked.has(id)) targets.add(id);
  }
}

function checkTarget(local: string, id: number, gh: Gh) {
  const read = gh([
    'api',
    '--paginate',
    '--slurp',
    `repos/${local}/issues/${id}/labels?per_page=100`,
  ]);
  if (!read.ok) throw new Error(`Cannot read labels for #${id}`);
  const pages: unknown = JSON.parse(read.text);
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray))
    throw new Error('Invalid label pages');
  checkLabels(pages.flat());
}

function overrides(row: LanePull & Record<string, unknown>) {
  const auto = row['autoMergeRequest'];
  if (row.armed !== (auto !== null) || (auto !== null && !isRecord(auto)))
    throw new Error('Invalid auto-merge metadata');
  return auto ? [auto['commitHeadline'], auto['commitBody']] : [];
}

function validatePull(
  row: Record<string, unknown>,
  repo: string,
  gh: Gh
): LanePull {
  if (
    !isLanePull(row) ||
    !row.id ||
    !row.head ||
    !Number.isSafeInteger(row.number) ||
    row.number < 1 ||
    row.labels.length !== row['labelCount'] ||
    row.checks.length !== row['checkCount'] ||
    typeof row['body'] !== 'string'
  )
    throw new Error('Incomplete PR metadata');
  const local = repo.toLowerCase();
  const checked = linkedIssues(row['closingIssuesReferences'], local);
  checkMessages(
    [row.title, row['body'], ...overrides(row)],
    local,
    checked,
    gh
  );
  return row;
}

export class FactoryPauseError extends Error {}

function unpausedPage(text: string) {
  const result: unknown = JSON.parse(text);
  if (!isRecord(result) || result['pauseCount'] !== 0)
    throw new FactoryPauseError(
      'Cannot confirm absence of factory-paused issues'
    );
  const value = result['pulls'];
  if (!Array.isArray(value))
    throw new Error('GitHub returned pull requests in an unknown shape.');
  const next = result['next'];
  return { rows: value, next: typeof next === 'string' ? next : null };
}

function parsePulls(value: readonly unknown[], repo: string, gh: Gh) {
  const pulls: LanePull[] = [];
  const errors: string[] = [];
  for (const row of value) {
    if (!isRecord(row) || typeof row['number'] !== 'number')
      throw new Error('GitHub returned pull requests in an unknown shape.');
    try {
      pulls.push(validatePull(row, repo, gh));
    } catch (error) {
      const uncertainHold =
        !Array.isArray(row['labels']) ||
        row['labels'].length !== row['labelCount'] ||
        !row['labels'].every((l) => typeof l === 'string' && l);
      const visible = {
        ...row,
        checks: [],
        labels: uncertainHold ? [] : row['labels'],
      };
      if (!isLanePull(visible)) throw error;
      pulls.push({ ...visible, uncertainHold, excluded: true });
      errors.push(`#${row['number']}: ${String(error)}`);
    }
  }
  return { pulls, errors };
}

function readPage(
  gh: Gh,
  repo: string,
  number: number | undefined,
  after: string | null
) {
  const [owner, name] = repo.split('/');
  const fields = [
    `query=${number ? REFRESH : QUERY}`,
    `owner=${owner}`,
    `name=${name}`,
    ...(after === null ? [] : [`after=${after}`]),
  ];
  const read = gh([
    'api',
    'graphql',
    ...fields.flatMap((field) => ['-f', field]),
    ...(number ? ['-F', `number=${number}`] : []),
    '--jq',
    SHAPE,
  ]);
  if (!read.ok) throw new Error(`Cannot read pull requests: ${read.text}`);
  return unpausedPage(read.text);
}

export function readPulls(repo: string, gh: Gh, number?: number) {
  const rows: unknown[] = [];
  let after: string | null = null;
  for (let page = 0; page < PAGES; page += 1) {
    const read = readPage(gh, repo, number, after);
    rows.push(...read.rows);
    after = read.next;
    if (after === null) return parsePulls(rows, repo, gh);
  }
  throw new Error('Too many open pull requests to read');
}

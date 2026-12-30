import { createHash } from 'node:crypto';
import {
  arrayOf,
  type Guard,
  type GuardedType,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
} from './checked-shape';
import type { Command } from './factory-command';
import {
  InvalidProposal,
  type Job,
  type Queue,
  type Reviews,
  type Storage,
  type Task,
} from './factory-core';
import { plain } from './factory-dialogue';

const nullableText = (x: unknown): x is string | null =>
  x === null || isString(x);
const isIssue = objectOf({
  number: isSafeInteger,
  title: isString,
  body: nullableText,
  state: isString,
  labels: arrayOf(objectOf({ name: isString })),
  pull_request: optional(isAny),
});
type Issue = GuardedType<typeof isIssue>;
const isRepository = objectOf({ full_name: isString });
const isPull = objectOf({
  number: optional(isSafeInteger),
  body: nullableText,
  head: objectOf({
    ref: isString,
    repo: optional(
      (x: unknown): x is GuardedType<typeof isRepository> | null =>
        x === null || isRepository(x)
    ),
  }),
  user: optional(objectOf({ id: isSafeInteger })),
  base: optional(objectOf({ ref: isString })),
});
type Pull = GuardedType<typeof isPull>;
const hasSha = objectOf({ sha: isString });
const ready = 'agent-ready';
const blocked = new Set([
  'claimed',
  'do-not-merge',
  'wontfix',
  'duplicate',
  'invalid',
  'question',
  'factory-paused',
]);
const labeled = (issue: Issue, label: string) =>
  issue.labels.some((item) => item.name === label);
function rank(issue: Issue): number {
  if (labeled(issue, 'ci-failure')) return 0;
  if (labeled(issue, 'bug-report') || labeled(issue, 'bug')) return 1;
  return labeled(issue, 'slo-failure') ? 3 : 2;
}
const branch = (id: number) => `factory/issue-${id}`;

export function checkpoint(issue: Task, base: string) {
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        base,
        issue.title,
        issue.body,
        issue.close ? 'Closes' : 'Refs',
      ])
    )
    .digest('hex');
  return branch(issue.number) + '-' + key.slice(0, 24);
}
function queued(issue: Issue) {
  return (
    issue.state === 'open' &&
    !issue.pull_request &&
    labeled(issue, ready) &&
    !issue.labels.some((item) => blocked.has(item.name))
  );
}
function saved(pull: Pull, issue: Task, repository: string): boolean {
  return (
    pull.head.ref.startsWith(`${branch(issue.number)}-`) &&
    pull.head.repo?.full_name === repository &&
    pull.base?.ref === 'main'
  );
}
function covered(issue: Task, pulls: Pull[]) {
  const named = new RegExp(`(?:^|/)(?:fix-)?issue-${issue.number}(?:-|$)`);
  const mentioned = new RegExp(`#${issue.number}\\b`);
  return pulls.some(
    ({ head, body }) => named.test(head.ref) || mentioned.test(body ?? '')
  );
}
export function eligible(issue: Issue, pulls: Pull[]) {
  return queued(issue) && !covered(task(issue), pulls);
}
export function issueLink(issue: Issue) {
  return labeled(issue, 'slo-failure') ? 'Refs' : 'Closes';
}

export function task(i: Issue): Task {
  return {
    number: i.number,
    title: i.title,
    body: i.body,
    ready: queued(i),
    close: issueLink(i) === 'Closes',
  };
}
type Api = <T>(
  guard: Guard<T>,
  path: string,
  data?: object,
  method?: string
) => T;
type List = <T>(guard: Guard<T>, path: string) => T[];

function client(command: Command, repository: string) {
  const api: Api = <T>(
    guard: Guard<T>,
    path: string,
    data?: object,
    method = data ? 'POST' : 'GET'
  ): T => {
    const args = ['api', `repos/${repository}/${path}`, '--method', method];
    if (data) args.push('--input', '-');
    const raw = command('gh', args, data && JSON.stringify(data));
    return parseChecked(guard, raw || 'null', 'GitHub ' + path);
  };
  const list: List = <T>(guard: Guard<T>, path: string): T[] => {
    const pages = parseChecked(
      arrayOf(arrayOf(guard)),
      command('gh', [
        'api',
        '--paginate',
        '--slurp',
        `repos/${repository}/${path}${path.includes('?') ? '&' : '?'}per_page=100`,
      ]),
      'GitHub pages ' + path
    );
    return pages.flat();
  };
  return { api, list };
}

function issueQueue(api: Api, list: List): Queue {
  return {
    list: () =>
      list(
        isIssue,
        'issues?state=open&labels=agent-ready&sort=created&direction=asc'
      )
        .toSorted((a, b) => rank(a) - rank(b))
        .map(task),
    get: (id) => task(api(isIssue, `issues/${id}`)),
    done: (id) =>
      api(isAny, `issues/${id}/labels/agent-ready`, undefined, 'DELETE'),
    triage: (id, reason) => {
      api(isAny, `issues/${id}/labels`, { labels: ['triage'] });
      return api(isAny, `issues/${id}/comments`, {
        body: `The software factory could not fix this, so it needs a person.\n\n> ${plain(reason).replaceAll('@', '')}`,
      });
    },
  };
}

const isCommit = objectOf({
  parents: arrayOf(hasSha),
  commit: objectOf({ message: isString }),
  files: arrayOf(objectOf({ filename: isString, status: isString })),
});
type Commit = GuardedType<typeof isCommit>;
const commitTitle = (id: number) => `Factory change for #${id}`;

function expected(
  { task: { number }, base }: Job,
  { parents, commit, files }: Commit,
  allow: (path: string) => boolean
): boolean {
  return (
    parents.length === 1 &&
    parents[0]?.sha === base &&
    commit.message === commitTitle(number) &&
    files.length > 0 &&
    files.length <= 12 &&
    files.every(
      ({ filename, status }) =>
        allow(filename) && ['added', 'modified'].includes(status)
    )
  );
}

function branches(
  { api, list }: { api: Api; list: List },
  allow: (path: string) => boolean,
  stop: () => Promise<boolean>
): Storage {
  return {
    async save({ task: { number }, base, key: ref }, changes) {
      const tree = api(hasSha, 'git/trees', {
        base_tree: api(objectOf({ tree: hasSha }), `git/commits/${base}`).tree
          .sha,
        tree: changes.map((change) => ({
          ...change,
          mode: '100644',
          type: 'blob',
        })),
      });
      const commit = api(hasSha, 'git/commits', {
        message: commitTitle(number),
        parents: [base],
        tree: tree.sha,
      });
      if (await stop()) return undefined;
      api(isAny, 'git/refs', { ref: `refs/heads/${ref}`, sha: commit.sha });
      return ref;
    },
    existing(job) {
      const found = list(
        objectOf({ ref: isString, object: hasSha }),
        `git/matching-refs/heads/${job.key}`
      ).find((item) => item.ref === `refs/heads/${job.key}`);
      if (!found) return undefined;
      if (!expected(job, api(isCommit, `commits/${found.object.sha}`), allow))
        throw new InvalidProposal('Unexpected branch contents');
      return job.key;
    },
  };
}

function pullReviews(
  { api, list }: { api: Api; list: List },
  command: Command,
  repository: string
): Reviews {
  const account = (): number =>
    parseChecked(
      isSafeInteger,
      command('gh', ['api', 'user', '--jq', '.id']),
      'GitHub user ID'
    );
  return {
    async checkSaved(ref) {
      const [owner] = repository.split('/');
      if (list(isPull, `pulls?state=closed&head=${owner}:${ref}`).length > 0)
        throw new InvalidProposal('Prior PR was closed');
    },
    publish({ task: issue }, ref) {
      const pull = api(objectOf({ number: isSafeInteger }), 'pulls', {
        base: 'main',
        head: ref,
        title: commitTitle(issue.number),
        body: `${issue.close ? 'Closes' : 'Refs'} #${issue.number}\n\nGenerated by the software factory. PR CI is the first test run, so review it before merging.`,
      });
      return pull.number;
    },
    mark: (id) =>
      api(isAny, `issues/${id}/labels`, { labels: ['agent-generated'] }),
    snapshot: (owners = false) => {
      const open = list(isPull, 'pulls?state=open');
      let owner: number | undefined;
      return (issue) => {
        const pull = open.find((item) => saved(item, issue, repository));
        if (owners && pull?.number) {
          owner ??= account();
          if (pull.user?.id === owner)
            return { covered: true, owned: pull.number };
        }
        return { covered: !!pull || covered(issue, open) };
      };
    },
  };
}

export function github(command: Command, repository: string) {
  const hub = client(command, repository);
  return {
    queue: issueQueue(hub.api, hub.list),
    reviews: pullReviews(hub, command, repository),
    storage: (allow: (path: string) => boolean, stop: () => Promise<boolean>) =>
      branches(hub, allow, stop),
    paused: () =>
      hub
        .list(isIssue, 'issues?state=open&labels=factory-paused')
        .some((issue) => !issue.pull_request),
  };
}

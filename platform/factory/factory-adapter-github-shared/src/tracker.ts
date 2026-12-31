import {
  arrayOf,
  checked,
  type GuardedType,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';
import type {
  Backlog,
  Ticket,
} from '@platform/factory-shared/operations-ports';
import { plain } from '@platform/factory-shared/text';
import { NOTE_LENGTH, type WorkItem } from '@platform/factory-shared/work';
import type { WorkQueue } from '@platform/factory-shared/work-ports';
import { Declined, type GitHubApi } from './api';
import type { GitHubLabels } from './github-config';
import { issueNumber } from './naming';

const isIssue = objectOf({
  number: isSafeInteger,
  title: isString,
  state: isString,
  body: optional(isAny),
  labels: arrayOf(objectOf({ name: isString })),
  pull_request: optional(isAny),
  html_url: optional(isString),
  created_at: optional(isString),
});
const isIssues = arrayOf(isIssue);
const isComments = arrayOf(objectOf({ body: optional(isAny) }));
const FAILED = 'A software factory attempt failed.\n\n> ';
const SHOWN_NOTES = 3;
type Issue = GuardedType<typeof isIssue>;

const labeled = (issue: Issue, label: string) =>
  issue.labels.some((entry) => entry.name === label);
const isPull = (issue: Issue) =>
  issue.pull_request !== undefined && issue.pull_request !== null;

function rank(issue: Issue, labels: GitHubLabels): number {
  const first = labels.priority.findIndex((group) =>
    group.some((label) => labeled(issue, label))
  );
  if (first >= 0) return first;
  return labels.priority.length + (labeled(issue, labels.keepsOpen) ? 1 : 0);
}
function attempts(issue: Issue, labels: GitHubLabels): number {
  const counts = issue.labels
    .filter(({ name }) => name.startsWith(labels.attempt))
    .map(({ name }) => Number(name.slice(labels.attempt.length)))
    .filter((count) => Number.isSafeInteger(count) && count > 0);
  return Math.max(0, ...counts);
}
function queued(issue: Issue, labels: GitHubLabels): boolean {
  return (
    issue.state === 'open' &&
    !isPull(issue) &&
    labeled(issue, labels.ready) &&
    !issue.labels.some((entry) => labels.blocked.includes(entry.name))
  );
}

export function toItem(value: unknown, labels: GitHubLabels): WorkItem {
  const issue = checked(isIssue, value, 'the issue');
  const attempt = attempts(issue, labels);
  return {
    id: String(issue.number),
    title: issue.title,
    body: typeof issue.body === 'string' ? issue.body : null,
    ready: queued(issue, labels),
    closes: !labeled(issue, labels.keepsOpen),
    ...(attempt > 0 ? { attempt } : {}),
  };
}

function toTicket(issue: Issue): Ticket {
  return {
    id: String(issue.number),
    title: issue.title,
    url: issue.html_url ?? '',
    createdAt: issue.created_at ?? '',
    labels: issue.labels.map(({ name }) => name),
  };
}

type Scope = {
  readonly api: GitHubApi;
  readonly labels: GitHubLabels;
  readonly at: (path: string) => string;
  readonly issue: (id: string, rest?: string) => string;
};

function workQueue({ api, labels, at, issue }: Scope): WorkQueue {
  return {
    list: async () =>
      checked(
        isIssues,
        await api.pages(
          at(
            `issues?state=open&labels=${labels.ready}&sort=created&direction=asc`
          )
        ),
        'the work queue'
      )
        .toSorted(
          (a, b) =>
            rank(a, labels) - rank(b, labels) ||
            attempts(a, labels) - attempts(b, labels)
        )
        .map((found) => toItem(found, labels)),
    get: async (id) => toItem(await api.rest('GET', issue(id)), labels),
    done: async (id) => {
      await api.rest('DELETE', issue(id, `/labels/${labels.ready}`));
    },
    triage: async (id, reason) => {
      await api.rest('POST', issue(id, '/labels'), { labels: [labels.triage] });
      await api.rest('POST', issue(id, '/comments'), {
        body: `The software factory could not fix this, so it needs a person.\n\n> ${plain(reason).replaceAll('@', '')}`,
      });
    },
    failed: async (id, note) => {
      const found = checked(
        isIssue,
        await api.rest('GET', issue(id)),
        'the issue'
      );
      const attempt = attempts(found, labels) + 1;
      await api.rest('POST', issue(id, '/labels'), {
        labels: [`${labels.attempt}${attempt}`],
      });
      await api.rest('POST', issue(id, '/comments'), {
        body: `${FAILED}${plain(note, NOTE_LENGTH).replaceAll('@', '')}`,
      });
      return attempt;
    },
    notes: async (id) =>
      checked(
        isComments,
        await api.pages(issue(id, '/comments')),
        'the issue comments'
      )
        .map(({ body }) => (typeof body === 'string' ? body : ''))
        .filter((body) => body.startsWith(FAILED))
        .map((body) => plain(body.slice(FAILED.length), NOTE_LENGTH))
        .slice(-SHOWN_NOTES),
  };
}

function backlog({ api, labels, at, issue }: Scope): Backlog {
  const tickets = async (label: string, limit: number) =>
    checked(
      isIssues,
      await api.rest(
        'GET',
        at(
          `issues?state=open&labels=${label}&per_page=${limit}&sort=created&direction=asc`
        )
      ),
      'the issue list'
    )
      .filter((entry) => !isPull(entry))
      .map(toTicket);
  return {
    queued: (limit) => tickets(labels.ready, limit),
    waiting: (limit) => tickets(labels.triage, limit),
    enqueue: async (id) => {
      await api.rest('POST', issue(id, '/labels'), { labels: [labels.ready] });
    },
    dequeue: async (id) => {
      try {
        await api.rest('DELETE', issue(id, `/labels/${labels.ready}`));
      } catch (error) {
        if (!(error instanceof Declined) || error.status !== 404) throw error;
      }
    },
  };
}

export function tracker(
  api: GitHubApi,
  repository: string,
  labels: GitHubLabels
) {
  const at = (path: string) => `repos/${repository}/${path}`;
  const scope: Scope = {
    api,
    labels,
    at,
    issue: (id, rest = '') => at(`issues/${issueNumber(id)}${rest}`),
  };
  return { queue: workQueue(scope), backlog: backlog(scope) };
}

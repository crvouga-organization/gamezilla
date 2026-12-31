import {
  arrayOf,
  checked,
  type GuardedType,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '../../../checked-shape';
import { plain } from '../../domain/text';
import type { WorkItem } from '../../domain/work';
import type { Backlog, Ticket } from '../../ports/operations';
import type { WorkQueue } from '../../ports/work';
import { Declined, type GitHubApi } from './api';
import { OBJECTIVE_LABEL, READY_LABEL, TRIAGE_LABEL } from './labels';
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
type Issue = GuardedType<typeof isIssue>;

const BLOCKED = new Set([
  'claimed',
  'do-not-merge',
  'wontfix',
  'duplicate',
  'invalid',
  'question',
  'factory-paused',
]);

const labeled = (issue: Issue, label: string) =>
  issue.labels.some((entry) => entry.name === label);
const isPull = (issue: Issue) =>
  issue.pull_request !== undefined && issue.pull_request !== null;

function rank(issue: Issue): number {
  if (labeled(issue, 'ci-failure')) return 0;
  if (labeled(issue, 'bug-report') || labeled(issue, 'bug')) return 1;
  return labeled(issue, OBJECTIVE_LABEL) ? 3 : 2;
}
function queued(issue: Issue): boolean {
  return (
    issue.state === 'open' &&
    !isPull(issue) &&
    labeled(issue, READY_LABEL) &&
    !issue.labels.some((entry) => BLOCKED.has(entry.name))
  );
}

export function toItem(value: unknown): WorkItem {
  const issue = checked(isIssue, value, 'the issue');
  return {
    id: String(issue.number),
    title: issue.title,
    body: typeof issue.body === 'string' ? issue.body : null,
    ready: queued(issue),
    closes: !labeled(issue, OBJECTIVE_LABEL),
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

export function tracker(api: GitHubApi, repository: string) {
  const at = (path: string) => `repos/${repository}/${path}`;
  const issue = (id: string, rest = '') =>
    at(`issues/${issueNumber(id)}${rest}`);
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
  const queue: WorkQueue = {
    list: async () =>
      checked(
        isIssues,
        await api.pages(
          at(
            `issues?state=open&labels=${READY_LABEL}&sort=created&direction=asc`
          )
        ),
        'the work queue'
      )
        .toSorted((a, b) => rank(a) - rank(b))
        .map(toItem),
    get: async (id) => toItem(await api.rest('GET', issue(id))),
    done: async (id) => {
      await api.rest('DELETE', issue(id, `/labels/${READY_LABEL}`));
    },
    triage: async (id, reason) => {
      await api.rest('POST', issue(id, '/labels'), { labels: [TRIAGE_LABEL] });
      await api.rest('POST', issue(id, '/comments'), {
        body: `The software factory could not fix this, so it needs a person.\n\n> ${plain(reason).replaceAll('@', '')}`,
      });
    },
  };
  const backlog: Backlog = {
    queued: (limit) => tickets(READY_LABEL, limit),
    waiting: (limit) => tickets(TRIAGE_LABEL, limit),
    enqueue: async (id) => {
      await api.rest('POST', issue(id, '/labels'), { labels: [READY_LABEL] });
    },
    dequeue: async (id) => {
      try {
        await api.rest('DELETE', issue(id, `/labels/${READY_LABEL}`));
      } catch (error) {
        if (!(error instanceof Declined) || error.status !== 404) throw error;
      }
    },
  };
  return { queue, backlog };
}

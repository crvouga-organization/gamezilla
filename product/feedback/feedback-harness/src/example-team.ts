import type { Clock } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { FaultSites } from '@platform/test-runtime-shared/fault-sites';
import { createBugReportHttpApp } from '@product/feedback-server/bug-report-http-app';
import { GitHubBugReportRecords } from '@product/feedback-server/github-bug-report-records';
import { objectStoreBugReportAttachments } from '@product/feedback-server/object-store-bug-reports';
import type {
  BugReport,
  BugReportRecords,
} from '@product/feedback-shared/types';
import { createRuntime } from 'emulates/github';

export const EXAMPLE_ORIGIN = 'http://local';

const GITHUB = 'http://github.mock';
const REPOSITORY = 'team/app';
const OUTAGE = 'example-team-not-receiving';
const PAGE = 100;
const MAX_PAGES = 1000;
const AS_THE_TEAM = { headers: { Authorization: 'Bearer example' } };

export type ReceivedBugReport = {
  readonly report: BugReport | null;
  readonly issue: string;
  readonly labels: readonly string[];
  readonly receivedAt: string;
};

type Issue = {
  readonly number: number;
  readonly body?: string | null;
  readonly labels?: readonly { name: string }[];
  readonly created_at: string;
};

function serviceClock(clock: Clock) {
  return {
    now: () => clock.now(),
    set: () => undefined,
    advance: () => undefined,
    freeze: () => undefined,
    unfreeze: () => undefined,
    reset: () => undefined,
    state: () => ({ now: clock.now(), frozen: false, offsetMs: 0 }),
  };
}

function isIssue(value: unknown): value is Issue {
  return (
    typeof value === 'object' &&
    value !== null &&
    'number' in value &&
    typeof value.number === 'number' &&
    'created_at' in value &&
    typeof value.created_at === 'string'
  );
}

function makeRepository(listOfWork: HttpClient): Promise<Response> {
  const [owner, name] = REPOSITORY.split('/');
  return listOfWork.fetch(`${GITHUB}/__admin/github/repositories`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner, name }),
  });
}

async function listIssuesPage(
  listOfWork: HttpClient,
  page: number
): Promise<readonly Issue[]> {
  const response = await listOfWork.fetch(
    `${GITHUB}/repos/${REPOSITORY}/issues?state=all&per_page=${PAGE}&page=${page}`,
    AS_THE_TEAM
  );
  const listed: unknown = await response.json();
  if (!Array.isArray(listed) || !listed.every(isIssue))
    throw new Error(`GitHub did not list issues on page ${page}`);
  return listed;
}

async function listAllIssues(listOfWork: HttpClient): Promise<Issue[]> {
  const issues: Issue[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const listed = await listIssuesPage(listOfWork, page);
    issues.push(...listed);
    if (listed.length < PAGE) return issues.sort((a, b) => a.number - b.number);
  }
  throw new Error(`GitHub listed more than ${MAX_PAGES} pages of issues`);
}

function createRecords(
  writer: GitHubBugReportRecords,
  repositoryMade: Promise<unknown>,
  reports: Map<string, BugReport>
): BugReportRecords {
  return {
    async find(id) {
      await repositoryMade;
      return writer.find(id);
    },
    async countOnDay(day, reporterId) {
      await repositoryMade;
      return writer.countOnDay(day, reporterId);
    },
    async record(report) {
      await repositoryMade;
      const created = await writer.record(report);
      reports.set(created.id, report);
      return created;
    },
    check: () => writer.check(),
  };
}

function createWriter(listOfWork: HttpClient): GitHubBugReportRecords {
  return new GitHubBugReportRecords({
    http: listOfWork,
    token: 'example',
    repository: REPOSITORY,
    environment: 'example',
    apiOrigin: GITHUB,
  });
}

function createServer(clock: Clock, records: BugReportRecords) {
  return createBugReportHttpApp({
    store: {
      records,
      attachments: objectStoreBugReportAttachments(
        new ObjectStoreImplInMemory()
      ),
    },
    clock,
    allowedOrigins: [EXAMPLE_ORIGIN],
  });
}

function createIssueTracker(clock: Clock) {
  let issuePosts = 0;
  const gitHub = createRuntime({ clock: serviceClock(clock), seed: 1 });
  const listOfWork: HttpClient = {
    fetch: (input, init) => {
      const request = new Request(input, init);
      if (
        request.method === 'POST' &&
        request.url === `${GITHUB}/repos/${REPOSITORY}/issues`
      )
        issuePosts++;
      return gitHub.fetch(request);
    },
  };
  return {
    listOfWork,
    watchRefusals() {
      const before = gitHub.faults.get(OUTAGE)?.hits;
      const posts = issuePosts;
      return (): FaultSites => {
        const hits = gitHub.faults.get(OUTAGE)?.hits;
        const fired = (hits ?? 0) > (before ?? 0);
        const eligible =
          before === undefined && hits === undefined && issuePosts > posts;
        return {
          teamStopsReceiving:
            fired || eligible ? [{ args: [], fired, placement: 'before' }] : [],
        };
      };
    },
    setReceiving(next: boolean): void {
      if (next) gitHub.faults.remove(OUTAGE);
      else
        gitHub.faults.add({
          id: OUTAGE,
          method: 'POST',
          status: 503,
          body: 'Unavailable',
        });
    },
  };
}

export type ConfigureRecords = (records: BugReportRecords) => BugReportRecords;

export function createExampleTeam(clock: Clock, configure?: ConfigureRecords) {
  const reports = new Map<string, BugReport>();
  let lastSent: (() => Promise<Response>) | null = null;
  let retries = 0;
  const { listOfWork, watchRefusals, setReceiving } = createIssueTracker(clock);
  const repositoryMade = makeRepository(listOfWork);
  const records = createRecords(
    createWriter(listOfWork),
    repositoryMade,
    reports
  );
  const server = createServer(clock, configure?.(records) ?? records);
  const http: HttpClient = {
    fetch(input, init) {
      const { signal: _signal, ...sent } = init ?? {};
      lastSent = () => server(new Request(input, sent));
      return server(new Request(input, init));
    },
  };
  return {
    http,
    canRetry: () => lastSent !== null,
    retries: () => retries,
    watchRefusals,
    setReceiving,
    async received(): Promise<readonly ReceivedBugReport[]> {
      await repositoryMade;
      return (await listAllIssues(listOfWork)).map((issue) => ({
        report: reports.get(String(issue.number)) ?? null,
        issue: issue.body ?? '',
        labels: (issue.labels ?? []).map((label) => label.name),
        receivedAt: issue.created_at,
      }));
    },
    async receiveAgain(): Promise<void> {
      if (!lastSent) return;
      await lastSent();
      retries++;
    },
  };
}

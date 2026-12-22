import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import * as z from 'zod';
import type { LabelSpec } from './finding-labels';
import { LABELS } from './finding-labels';
import type { IssueTracker } from './issue-tracker';
import type { IssueChange, TrackedIssue } from './tracked-finding';

export type GhResult = {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
};

export type GitHubAccess = {
  readonly repository: string;
  readonly gh: (args: readonly string[], input?: string) => Promise<GhResult>;
  readonly pause: (ms: number) => Promise<void>;
};

const READ_PAUSES_MS = [2_000, 8_000] as const;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

const ISSUE = z.object({
  number: z.int().positive(),
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  labels: z.array(z.object({ name: z.string() })),
  created_at: z.string(),
  updated_at: z.string(),
  closed_at: z.string().nullable(),
  pull_request: z.unknown().optional(),
});
const PAGES = z.array(z.array(ISSUE));
const LABEL_PAGES = z.array(z.array(z.object({ name: z.string() })));

export class GitHubRateLimited extends Error {
  constructor(detail: string) {
    assert.nonEmptyString(detail, 'a rate limit error quotes GitHub');
    super(`GitHub refused more requests for now: ${detail}`);
    this.name = 'GitHubRateLimited';
  }
}

function trackedIssue(issue: z.infer<typeof ISSUE>): TrackedIssue {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    labels: issue.labels.map(({ name }) => name),
    state: issue.state,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    closedAt: issue.closed_at,
  };
}

function failure(result: GhResult): Error {
  const detail = result.stderr.trim().slice(0, 500) || 'no error text';
  return /rate limit|HTTP 429/i.test(detail)
    ? new GitHubRateLimited(detail)
    : new Error(`GitHub request failed: ${detail}`);
}

async function read(
  { gh, pause }: GitHubAccess,
  args: readonly string[]
): Promise<unknown> {
  for (const pauseMs of READ_PAUSES_MS) {
    const result = await gh(['api', ...args]);
    if (result.ok) return JSON.parse(result.stdout);
    const error = failure(result);
    if (error instanceof GitHubRateLimited) throw error;
    await pause(pauseMs);
  }
  const last = await gh(['api', ...args]);
  if (!last.ok) throw failure(last);
  return JSON.parse(last.stdout);
}

async function write(
  { gh }: GitHubAccess,
  method: 'POST' | 'PATCH',
  path: string,
  body: Readonly<Record<string, unknown>>
): Promise<unknown> {
  const result = await gh(
    ['api', '--method', method, path, '--input', '-'],
    JSON.stringify(body)
  );
  if (!result.ok) throw failure(result);
  return JSON.parse(result.stdout);
}

function patchOf(
  labels: readonly string[],
  change: IssueChange
): Readonly<Record<string, unknown>> {
  const removed = new Set(change.removeLabels ?? []);
  const added = change.addLabels ?? [];
  const next = [
    ...new Set([...labels.filter((label) => !removed.has(label)), ...added]),
  ];
  return {
    ...(change.body === undefined ? {} : { body: change.body }),
    ...(removed.size === 0 && added.length === 0 ? {} : { labels: next }),
    ...(change.state === undefined
      ? {}
      : {
          state: change.state,
          state_reason: change.state === 'open' ? 'reopened' : 'not_planned',
        }),
  };
}

export function githubIssueTracker(access: GitHubAccess): IssueTracker {
  const { repository } = access;
  assert.ok(REPOSITORY.test(repository), 'a repository is owner/name');
  const issues = `repos/${repository}/issues`;
  return {
    list: async () => {
      const pages = PAGES.parse(
        await read(access, [
          '--paginate',
          '--slurp',
          `${issues}?labels=${encodeURIComponent(LABELS.source)}&state=all&per_page=100`,
        ])
      );
      return pages
        .flat()
        .filter((issue) => issue.pull_request === undefined)
        .map(trackedIssue);
    },
    create: async ({ title, body, labels }) =>
      trackedIssue(
        ISSUE.parse(
          await write(access, 'POST', issues, { title, body, labels })
        )
      ),
    change: async (issue, change) => {
      const path = `${issues}/${String(change.number)}`;
      const current = trackedIssue(ISSUE.parse(await read(access, [path])));
      if (current.updatedAt !== issue.updatedAt) return null;
      const updated = trackedIssue(
        ISSUE.parse(
          await write(access, 'PATCH', path, patchOf(current.labels, change))
        )
      );
      if (change.comment === undefined) return updated;
      await write(access, 'POST', `${path}/comments`, { body: change.comment });
      return trackedIssue(ISSUE.parse(await read(access, [path])));
    },
  };
}

export async function ensureLabels(
  access: GitHubAccess,
  labels: readonly LabelSpec[]
): Promise<readonly string[]> {
  const path = `repos/${access.repository}/labels`;
  const existing = LABEL_PAGES.parse(
    await read(access, ['--paginate', '--slurp', `${path}?per_page=100`])
  )
    .flat()
    .map(({ name }) => name);
  const missing = labels.filter(({ name }) => !existing.includes(name));
  for (const label of missing) await write(access, 'POST', path, label);
  return [...existing, ...missing.map(({ name }) => name)];
}

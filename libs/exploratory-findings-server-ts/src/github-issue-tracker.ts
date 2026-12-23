import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import * as z from 'zod';
import type { LabelSpec } from './finding-labels';
import { LABELS } from './finding-labels';
import type { GitHubAccess } from './gh-command';
import { readGitHub, writeGitHub } from './gh-command';
import type { IssueTracker } from './issue-tracker';
import type { IssueChange, TrackedIssue } from './tracked-finding';

const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;
const LISTING_PAUSES_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const;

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
  const list = async (): Promise<readonly TrackedIssue[]> => {
    const pages = PAGES.parse(
      await readGitHub(access, [
        '--paginate',
        '--slurp',
        `${issues}?labels=${encodeURIComponent(LABELS.source)}&state=all&per_page=100`,
      ])
    );
    return pages
      .flat()
      .filter((issue) => issue.pull_request === undefined)
      .map(trackedIssue);
  };
  return {
    list,
    untilListed: async (numbers) => {
      for (const pauseMs of LISTING_PAUSES_MS) {
        const listed = new Set((await list()).map(({ number }) => number));
        if (numbers.every((number) => listed.has(number))) return true;
        await access.pause(pauseMs);
      }
      return false;
    },
    create: async ({ title, body, labels }) =>
      trackedIssue(
        ISSUE.parse(
          await writeGitHub(access, 'POST', issues, { title, body, labels })
        )
      ),
    change: async (issue, change) => {
      const path = `${issues}/${String(change.number)}`;
      const current = trackedIssue(
        ISSUE.parse(await readGitHub(access, [path]))
      );
      if (current.updatedAt !== issue.updatedAt) return null;
      const updated = trackedIssue(
        ISSUE.parse(
          await writeGitHub(
            access,
            'PATCH',
            path,
            patchOf(current.labels, change)
          )
        )
      );
      if (change.comment === undefined) return updated;
      await writeGitHub(access, 'POST', `${path}/comments`, {
        body: change.comment,
      });
      return trackedIssue(ISSUE.parse(await readGitHub(access, [path])));
    },
  };
}

export async function ensureLabels(
  access: GitHubAccess,
  labels: readonly LabelSpec[]
): Promise<readonly string[]> {
  const path = `repos/${access.repository}/labels`;
  const existing = LABEL_PAGES.parse(
    await readGitHub(access, ['--paginate', '--slurp', `${path}?per_page=100`])
  )
    .flat()
    .map(({ name }) => name);
  const missing = labels.filter(({ name }) => !existing.includes(name));
  for (const label of missing) await writeGitHub(access, 'POST', path, label);
  return [...existing, ...missing.map(({ name }) => name)];
}

import * as z from 'zod';
import type { FilingPlan } from './filing-plan';
import type { IssueContext, NewIssue } from './finding-issue';
import { newIssue } from './finding-issue';
import { withIssueNumber } from './finding-status';
import type { IssueChange, TrackedIssue } from './tracked-finding';

export type IssueTracker = {
  readonly list: () => Promise<readonly TrackedIssue[]>;
  readonly create: (issue: NewIssue) => Promise<TrackedIssue>;
  readonly untilListed: (numbers: readonly number[]) => Promise<boolean>;
  readonly change: (
    issue: TrackedIssue,
    change: IssueChange
  ) => Promise<TrackedIssue | null>;
};

export type AppliedChanges = {
  readonly changed: readonly number[];
  readonly skipped: readonly number[];
};

const TRACKED_FILE = z.object({
  schema: z.literal('tracked-findings'),
  version: z.literal(1),
  issues: z.array(
    z.object({
      number: z.int().positive(),
      title: z.string(),
      body: z.string(),
      labels: z.array(z.string()),
      state: z.enum(['open', 'closed']),
      createdAt: z.string(),
      updatedAt: z.string(),
      closedAt: z.string().nullable(),
    })
  ),
});

export type TrackedFile = z.infer<typeof TRACKED_FILE>;

export function trackedFile(issues: readonly TrackedIssue[]): TrackedFile {
  return TRACKED_FILE.parse({
    schema: 'tracked-findings',
    version: 1,
    issues,
  });
}

export function readTrackedFile(value: unknown): readonly TrackedIssue[] {
  return TRACKED_FILE.parse(value).issues;
}

export async function applyChanges(
  tracker: IssueTracker,
  issues: readonly TrackedIssue[],
  changes: readonly IssueChange[]
): Promise<AppliedChanges> {
  const known = new Map(issues.map((issue) => [issue.number, issue]));
  const changed: number[] = [];
  const skipped: number[] = [];
  for (const change of changes) {
    const issue = known.get(change.number);
    const updated =
      issue === undefined ? null : await tracker.change(issue, change);
    if (updated === null) {
      skipped.push(change.number);
      continue;
    }
    known.set(change.number, updated);
    changed.push(change.number);
  }
  return { changed, skipped };
}

export async function fileNewFindings(
  tracker: IssueTracker,
  create: FilingPlan['create'],
  context: IssueContext
): Promise<readonly number[]> {
  const created: number[] = [];
  for (const { finding, record } of create) {
    const issue = await tracker.create(
      newIssue(record, finding.report, context)
    );
    created.push(issue.number);
    await tracker.change(issue, {
      number: issue.number,
      why: 'name its own number in the commands',
      body: withIssueNumber(issue.body, issue.number),
    });
  }
  return created;
}

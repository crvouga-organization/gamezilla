import type { FilingPlan } from './filing-plan';
import type { IssueContext, NewIssue } from './finding-issue';
import { newIssue } from './finding-issue';
import { withIssueNumber } from './finding-status';
import type { IssueChange, TrackedIssue } from './tracked-finding';

export type IssueTracker = {
  readonly list: () => Promise<readonly TrackedIssue[]>;
  readonly create: (issue: NewIssue) => Promise<TrackedIssue>;
  readonly change: (
    issue: TrackedIssue,
    change: IssueChange
  ) => Promise<TrackedIssue | null>;
};

export type AppliedChanges = {
  readonly changed: readonly number[];
  readonly skipped: readonly number[];
};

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

import type { IssueTracker } from '../src/issue-tracker';
import type { TrackedIssue } from '../src/tracked-finding';

export type MemoryTracker = IssueTracker & {
  readonly all: () => readonly TrackedIssue[];
  readonly get: (number: number) => TrackedIssue;
  readonly edit: (number: number, change: Partial<TrackedIssue>) => void;
  readonly comments: string[];
};

export function memoryTracker(now: () => string): MemoryTracker {
  const issues = new Map<number, TrackedIssue>();
  const comments: string[] = [];
  const revision = { count: 0 };
  const stamp = (): string => {
    revision.count += 1;
    return `${now()} #${String(revision.count)}`;
  };
  const get = (number: number): TrackedIssue => {
    const issue = issues.get(number);
    if (issue === undefined) throw new Error(`no issue ${String(number)}`);
    return issue;
  };
  const edit = (number: number, change: Partial<TrackedIssue>): void => {
    issues.set(number, { ...get(number), ...change, updatedAt: stamp() });
  };
  return {
    comments,
    get,
    edit,
    all: () => [...issues.values()],
    list: async () => [...issues.values()],
    untilListed: async (numbers) =>
      numbers.every((number) => issues.has(number)),
    create: async ({ title, body, labels }) => {
      const issue: TrackedIssue = {
        number: issues.size + 1,
        title,
        body,
        labels,
        state: 'open',
        createdAt: now(),
        updatedAt: stamp(),
        closedAt: null,
      };
      issues.set(issue.number, issue);
      return issue;
    },
    change: async (issue, change) => {
      const current = get(issue.number);
      if (current.updatedAt !== issue.updatedAt) return null;
      const removed = new Set(change.removeLabels ?? []);
      edit(issue.number, {
        body: change.body ?? current.body,
        labels: [
          ...new Set([
            ...current.labels.filter((label) => !removed.has(label)),
            ...(change.addLabels ?? []),
          ]),
        ],
        state: change.state ?? current.state,
        closedAt: change.state === 'closed' ? now() : current.closedAt,
      });
      if (change.comment !== undefined) comments.push(change.comment);
      return get(issue.number);
    },
  };
}

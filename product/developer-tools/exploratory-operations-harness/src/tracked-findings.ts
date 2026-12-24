import type { GitHubAccess } from '@platform/exploratory-findings-server/gh-command';
import { githubIssueTracker } from '@platform/exploratory-findings-server/github-issue-tracker';
import type { TrackedFinding } from '@platform/exploratory-findings-server/tracked-finding';
import { trackedFindings } from '@platform/exploratory-findings-server/tracked-finding';

export async function readFindings(
  access: GitHubAccess
): Promise<readonly TrackedFinding[]> {
  const issues = await githubIssueTracker(access).list();
  return trackedFindings(issues).findings;
}

export async function readFinding(
  access: GitHubAccess,
  number: number
): Promise<TrackedFinding> {
  const findings = await readFindings(access);
  const finding = findings.find(({ issue }) => issue.number === number);
  if (finding === undefined)
    throw new Error(
      `#${String(number)} is not an exploratory finding with a readable record`
    );
  return finding;
}

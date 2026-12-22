import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import { githubIssueTracker } from '@libs/exploratory-findings-server-ts/github-issue-tracker';
import type { TrackedFinding } from '@libs/exploratory-findings-server-ts/tracked-finding';
import { trackedFindings } from '@libs/exploratory-findings-server-ts/tracked-finding';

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

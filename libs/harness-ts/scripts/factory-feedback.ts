import { inWindow, observationWindow, uniqueRecords } from './factory-outcomes';
import { count, distribution, list, record, text } from './factory-samples';

function feedbackRevision(value: unknown) {
  const revision = text(value);
  if (!/^[a-f0-9]{40}$/.test(revision))
    throw new Error('Invalid feedback revision');
  return revision;
}

function firstProduction(
  source: ReturnType<typeof record>,
  window: ReturnType<typeof observationWindow>
) {
  const first = new Map<string, number>();
  for (const release of uniqueRecords(source['releases'])) {
    if (
      release['environment'] !== 'production' ||
      release['conclusion'] !== 'success'
    )
      continue;
    const revision = feedbackRevision(release['revision']);
    if (release['validatedRevision'] !== revision) continue;
    const at = inWindow(release['validatedAtMs'], window);
    for (const sha of [
      revision,
      ...list(release['includedRevisions']).map(feedbackRevision),
    ]) {
      first.set(sha, Math.min(at, first.get(sha) ?? at));
    }
  }
  return first;
}

function submissionTime(
  issue: ReturnType<typeof record>,
  window: ReturnType<typeof observationWindow>
) {
  return issue['reportedAtMs'] === undefined
    ? undefined
    : inWindow(issue['reportedAtMs'], window);
}

export function feedbackMetrics(value: unknown) {
  const source = record(value);
  const window = observationWindow(source);
  const first = firstProduction(source, window);
  const issues = uniqueRecords(source['issues']).filter((issue) =>
    list(issue['labels']).includes('bug-report')
  );
  const intake: number[] = [];
  const promotion: number[] = [];
  const merges: number[] = [];
  const deliveries: number[] = [];
  const reported: number[] = [];
  for (const issue of issues) {
    const created = inWindow(issue['createdAtMs'], window);
    const submitted = submissionTime(issue, window);
    if (submitted !== undefined) {
      if (submitted > created)
        throw new Error('Report timestamp follows issue creation');
      intake.push(created - submitted);
    }
    if (
      issue['mergedAtMs'] === undefined &&
      issue['mergedRevision'] === undefined
    )
      continue;
    const merged = inWindow(issue['mergedAtMs'], window);
    merges.push(count(merged - created));
    if (issue['mergedRevision'] === undefined) continue;
    const validated = first.get(feedbackRevision(issue['mergedRevision']));
    if (validated === undefined) continue;
    if (validated < merged)
      throw new Error('Production validation precedes merge');
    deliveries.push(validated - created);
    promotion.push(validated - merged);
    if (submitted !== undefined) reported.push(validated - submitted);
  }
  return {
    issues: issues.length,
    mergedWithoutProductionEvidence: merges.length - deliveries.length,
    reportToIssueMs: distribution(intake),
    mergeToProductionMs: distribution(promotion),
    issueToMergeMs: distribution(merges),
    issueToProductionMs: distribution(deliveries),
    reportToProductionMs: distribution(reported),
  };
}

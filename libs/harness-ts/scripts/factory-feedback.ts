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

export function feedbackMetrics(value: unknown) {
  const source = record(value);
  const window = observationWindow(source);
  const first = firstProduction(source, window);
  const issues = uniqueRecords(source['issues']).filter((issue) =>
    list(issue['labels']).includes('bug-report')
  );
  const merges: number[] = [];
  const deliveries: number[] = [];
  const reported: number[] = [];
  for (const issue of issues) {
    const created = inWindow(issue['createdAtMs'], window);
    if (
      issue['mergedAtMs'] === undefined &&
      issue['mergedRevision'] === undefined
    )
      continue;
    const merged = inWindow(issue['mergedAtMs'], window);
    const validated = first.get(feedbackRevision(issue['mergedRevision']));
    merges.push(count(merged - created));
    if (validated === undefined) continue;
    if (validated < merged)
      throw new Error('Production validation precedes merge');
    deliveries.push(validated - created);
    if (issue['reportedAtMs'] !== undefined) {
      const submitted = inWindow(issue['reportedAtMs'], window);
      if (submitted > created)
        throw new Error('Report timestamp follows issue creation');
      reported.push(validated - submitted);
    }
  }
  return {
    issues: issues.length,
    issueToMergeMs: distribution(merges),
    issueToProductionMs: distribution(deliveries),
    reportToProductionMs: distribution(reported),
  };
}

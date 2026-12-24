export const success = { status: 'completed', conclusion: 'success' };
export const candidate = {
  event: 'pull_request',
  head: 'a'.repeat(40),
  revision: 'b'.repeat(40),
  repositoryId: 13,
  workflowId: 45,
  runId: 87,
  attempt: 2,
  observedAt: 1_800_000_000,
};

export function evidence(target = candidate) {
  const run = {
    ...success,
    path: '.github/workflows/ui-quality.yml',
    head_sha: target.head,
    event: target.event,
    repository: { id: 13 },
    workflow_id: 45,
    id: 87,
    run_attempt: 2,
  };
  function job(id: number, name: string, steps: string[]) {
    return {
      ...success,
      completed_at: new Date((target.observedAt - 2) * 1000).toISOString(),
      name,
      id,
      head_sha: target.head,
      run_id: 87,
      run_attempt: 2,
      steps: steps.map((name) => ({ ...success, name })),
    };
  }
  const jobs = [
    job(1, 'ui-quality:prepare', [
      'Build static Storybook',
      'Verify Storybook coverage',
      'Precompute UIClip prompt embeddings and manifest',
      'Size parallel shard matrix from runner headroom',
      'Pack Storybook bundle and manifest for shards',
      'Upload shard input bundle',
    ]),
    job(2, 'ui-quality:report', [
      'Download all shard score artifacts',
      'Merge shards and publish UI quality summary',
      'Require all UI shards and the complete report',
      'Verify all stories for ' + target.event + ' at ' + target.revision,
      'Retain UI quality report and thumbnails',
    ]),
    ...[1, 2].map((n) =>
      job(2 + n, 'ui-quality:shard (' + String(n) + '/2)', [
        'Download shard input bundle',
        'Unpack Storybook bundle and manifest',
        'Capture screenshots and score with UIClip ONNX',
        'Upload shard scores and worst thumbnails',
      ])
    ),
  ];
  return { run, page: { total_count: jobs.length, jobs } };
}

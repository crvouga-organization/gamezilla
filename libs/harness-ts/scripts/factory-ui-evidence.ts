// @io-wall-ok clock filesystem process
import { readFileSync, statSync } from 'node:fs';
import { count, list, record, text } from './factory-samples';

type Row = ReturnType<typeof record>;

const freshnessSeconds = 1800;

function freshObservation(value: unknown, now: number) {
  const observedAt = count(value);
  if (observedAt > count(now) || now - observedAt >= freshnessSeconds)
    throw new Error('Stale UI observation');
  return observedAt;
}

function identity(value: unknown, now: number) {
  const target = record(value);
  const observedAt = freshObservation(target['observedAt'], now);
  const event = text(target['event']);
  const head = text(target['head']);
  const revision = text(target['revision']);
  if (
    !['pull_request', 'merge_group'].includes(event) ||
    ![head, revision].every((sha) => /^[a-f0-9]{40}$/.test(sha))
  )
    throw new Error('Expected a PR or queue candidate');
  if (event === 'merge_group' && head !== revision)
    throw new Error('Queue candidate moved');
  const repository = count(target['repositoryId']);
  const workflow = count(target['workflowId']);
  const id = count(target['runId']);
  const attempt = count(target['attempt']);
  if (!repository || !workflow || !id || !attempt)
    throw new Error('Missing trusted run identity');
  return {
    observedAt,
    event,
    head,
    revision,
    repositoryId: repository,
    workflowId: workflow,
    runId: id,
    attempt,
  };
}

function completed(row: Row) {
  if (row['status'] !== 'completed' || row['conclusion'] !== 'success')
    throw new Error('Incomplete UI verification');
}

function matchesRun(run: Row, target: ReturnType<typeof identity>) {
  completed(run);
  if (
    run['path'] !== '.github/workflows/ui-quality.yml' ||
    run['event'] !== target.event ||
    run['head_sha'] !== target.head ||
    record(run['repository'])['id'] !== target.repositoryId ||
    run['workflow_id'] !== target.workflowId ||
    run['id'] !== target.runId ||
    run['run_attempt'] !== target.attempt
  )
    throw new Error('Unrelated UI run');
}

function successfulSteps(job: Row, required: readonly string[]) {
  const steps = list(job['steps']).map(record);
  const names = new Set(required);
  let index = 0;
  for (const step of steps) {
    const name = text(step['name']);
    if (!names.has(name)) continue;
    if (name !== required[index])
      throw new Error('Duplicate or out-of-order UI step ' + name);
    completed(step);
    index++;
  }
  if (index !== required.length)
    throw new Error('Missing UI step ' + String(required[index]));
}

function matchesJob(job: Row, target: ReturnType<typeof identity>) {
  if (
    job['run_id'] !== target.runId ||
    job['run_attempt'] !== target.attempt ||
    job['head_sha'] !== target.head
  )
    throw new Error('Unrelated UI job');
}

function requireFreshJob(job: Row, observedAt: number, now: number) {
  completed(job);
  const timestamp = text(job['completed_at']);
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time)) throw new Error('Invalid UI job timestamp');
  const utc = new Date(time).toISOString();
  if (
    (timestamp !== utc && timestamp !== utc.replace('.000Z', 'Z')) ||
    time > observedAt * 1000 ||
    now * 1000 - time >= freshnessSeconds * 1000
  )
    throw new Error('Invalid or stale UI job completion');
}

function successfulJobs(
  value: unknown,
  target: ReturnType<typeof identity>,
  now: number
) {
  const page = record(value);
  const jobs = list(page['jobs']).map(record);
  if (count(page['total_count']) !== jobs.length || jobs.length > 21)
    throw new Error('Incomplete UI jobs');
  const ids = new Set<number>();
  const results = new Map<string, Row>();
  for (const job of jobs) {
    const name = text(job['name']);
    const id = count(job['id']);
    if (!id || ids.has(id) || results.has(name))
      throw new Error('Ambiguous UI jobs');
    matchesJob(job, target);
    ids.add(id);
    if (name !== 'ui-quality:comment')
      requireFreshJob(job, target.observedAt, now);
    results.set(name, job);
  }
  results.delete('ui-quality:comment');
  return results;
}

export function verifyUiEvidence(
  candidate: unknown,
  run: unknown,
  page: unknown,
  now: number
) {
  const target = identity(candidate, now);
  matchesRun(record(run), target);
  const jobs = successfulJobs(page, target, now);
  const prepare = record(jobs.get('ui-quality:prepare'));
  const report = record(jobs.get('ui-quality:report'));
  successfulSteps(prepare, [
    'Build static Storybook',
    'Verify Storybook coverage',
    'Precompute UIClip prompt embeddings and manifest',
    'Size parallel shard matrix from runner headroom',
    'Pack Storybook bundle and manifest for shards',
    'Upload shard input bundle',
  ]);
  successfulSteps(report, [
    'Download all shard score artifacts',
    'Merge shards and publish UI quality summary',
    'Require all UI shards and the complete report',
    'Verify all stories for ' + target.event + ' at ' + target.revision,
    'Retain UI quality report and thumbnails',
  ]);
  const shards = jobs.size - 2;
  if (shards < 1 || shards > 18) throw new Error('Invalid UI shard count');
  for (let index = 1; index <= shards; index++) {
    const job = record(
      jobs.get(
        'ui-quality:shard (' + String(index) + '/' + String(shards) + ')'
      )
    );
    successfulSteps(job, [
      'Download shard input bundle',
      'Unpack Storybook bundle and manifest',
      'Capture screenshots and score with UIClip ONNX',
      'Upload shard scores and worst thumbnails',
    ]);
  }
  return { ...target, shards };
}

function load(path: string | undefined): unknown {
  if (!path || statSync(path).size > 4 * 1024 * 1024)
    throw new Error('Supply bounded candidate, run and attempt jobs JSON');
  return JSON.parse(readFileSync(path, 'utf8'));
}

if (import.meta.main) {
  const [candidate, run, jobs] = process.argv.slice(2);
  process.stdout.write(
    JSON.stringify(
      verifyUiEvidence(
        load(candidate),
        load(run),
        load(jobs),
        Math.floor(Date.now() / 1000)
      )
    ) + '\n'
  );
}

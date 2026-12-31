// @io-wall-ok filesystem process environment
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arrayOf, integerBetween, isString, objectOf } from './checked-shape';
import { sanitized } from './failure-workflow-history';
import type { Job, Run } from './workflow-evidence';

const shape = objectOf({
  shard: isString,
  result: objectOf({
    seed: integerBetween(-(2 ** 31), 2 ** 31 - 1),
    failedFiles: arrayOf(isString),
    replayFiles: arrayOf(isString),
  }),
});

function readRecord(path: string): unknown {
  if (!fs.existsSync(path)) return;
  const text = fs.readFileSync(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
}

function randomizedCases(
  suite: 'fuzz' | 'pbt-random',
  shard: string,
  data: unknown,
  replay: boolean
): Job[] {
  if (!shape(data) || data.shard !== shard) return [];
  const { seed, failedFiles, replayFiles } = data.result;
  const failed = failedFiles.length > 0;
  const files = failed ? failedFiles : replay ? replayFiles : [];
  return files
    .filter(
      (file) =>
        /^(?:product|platform)\/(?:[\w-][\w.-]*\/)+[\w-][\w.-]*\.test\.tsx?$/.test(
          file
        ) &&
        sanitized(file) === file &&
        file.length <= 190
    )
    .map((file) => ({
      name: suite + ' replay_seed ' + seed + ' ' + file,
      conclusion: failed ? 'failure' : 'success',
    }));
}

function disposable(fs: object): fs is {
  mkdtempDisposableSync(prefix: string): { path: string; remove(): void };
} {
  return (
    'mkdtempDisposableSync' in fs &&
    typeof fs.mkdtempDisposableSync === 'function'
  );
}

function downloadArtifact(run: Run, name: string, directory: string) {
  execFileSync(
    'gh',
    [
      'run',
      'download',
      String(run.id),
      '--repo',
      process.env['GITHUB_REPOSITORY'] ?? '',
      '--name',
      name,
      '--dir',
      directory,
    ],
    { timeout: 30000 }
  );
}

function shardCases(
  run: Run,
  shard: RegExpExecArray,
  replay: boolean,
  download: typeof downloadArtifact
): Job[] | undefined {
  if (!disposable(fs))
    throw new Error('Disposable temporary directory required');
  const scratch = fs.mkdtempDisposableSync(join(tmpdir(), 'randomized-'));
  const directory = scratch.path;
  try {
    const name = [
      'verify-nightly-random',
      run.id,
      run.run_attempt,
      shard[1],
    ].join('-');
    try {
      download(run, name, directory);
    } catch {
      console.warn('Randomized evidence unavailable for ' + name);
      return;
    }
    const cases: Job[] = [];
    for (const suite of ['fuzz', 'pbt-random'] as const) {
      const path = join(
        directory,
        'apps/stack/.cache/randomized',
        suite + '.json'
      );
      cases.push(
        ...randomizedCases(
          suite,
          shard[1] + '/' + shard[2],
          readRecord(path),
          replay
        )
      );
    }
    return cases;
  } finally {
    scratch.remove();
  }
}

function successfulReplay(
  run: Run,
  job: Job,
  result: string | null | undefined
) {
  return (
    run.event === 'workflow_dispatch' &&
    job.conclusion === 'success' &&
    result === 'success'
  );
}

function retained(job: Job) {
  return job.steps?.some(
    (s) => s.name === 'Retain randomized evidence' && s.conclusion === 'success'
  );
}

export function randomizedEvidence(
  run: Run,
  jobs: Job[],
  download = downloadArtifact
) {
  if (
    run.path !== '.github/workflows/verify-randomized-tests.yml' ||
    !['workflow_dispatch', 'schedule'].includes(run.event)
  )
    return jobs;
  return jobs.flatMap((job): Job[] => {
    const shard = /^verify-nightly:random \((\d+)\/(\d+)\)$/.exec(job.name);
    const test = job.steps?.find((s) => s.name === 'verify-nightly:random');
    const replay = successfulReplay(run, job, test?.conclusion);
    if (!shard || (!replay && job.conclusion !== 'failure') || !retained(job))
      return [job];
    const cases = shardCases(run, shard, replay, download);
    if (!cases) return replay ? [] : [job];
    return cases.some((c) => c.conclusion === 'failure') &&
      test?.conclusion === 'failure'
      ? cases
      : [job, ...cases];
  });
}

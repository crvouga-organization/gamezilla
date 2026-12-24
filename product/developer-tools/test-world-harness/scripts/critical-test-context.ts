// @io-wall-ok environment process platform
import { createHash } from 'node:crypto';

function fingerprint(fields: readonly unknown[]) {
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function runnerIdentity(started: number) {
  const env = process.env;
  if (env['GITHUB_ACTIONS'] === 'true')
    return fingerprint([
      'actions',
      env['GITHUB_REPOSITORY_ID'],
      env['GITHUB_RUN_ID'],
      env['GITHUB_RUN_ATTEMPT'],
      env['GITHUB_JOB'],
    ]);
  return fingerprint(['local', started, process.pid]);
}

export function testContext(digest: string, started: number) {
  const env = process.env;
  const run = runnerIdentity(started);
  const inputs = fingerprint([
    digest,
    process.platform,
    process.arch,
    Bun.version,
    env['HARNESS_FIDELITY'],
    env['FC_SEED'],
    env['PBT_NUM_RUNS'],
    env['PBT_RANDOM'],
  ]);
  return { run, inputs };
}

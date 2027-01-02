// @io-wall-ok filesystem environment
import { appendFileSync, readFileSync } from 'node:fs';
import { deploymentsOf } from '../src/cloudflare-wire.ts';
import { productionHasWaited } from '../src/promotion-wait.ts';
import {
  compareGithub,
  currentWebSource,
  requireReleaseWorkflow,
} from '../src/release-context.ts';
import { releaseRunReader } from '../src/release-run.ts';
import { waitForRelease } from '../src/release-wait.ts';
import { releaseTime, writeLine } from './cli-runtime.ts';
import { cloudflare, productTargets, required } from './rollback.ts';

async function main(): Promise<void> {
  requireReleaseWorkflow(process.env);
  const repository = required('GITHUB_REPOSITORY');
  const token = required('GITHUB_TOKEN');
  const commit = required('GITHUB_SHA');
  const { workerName } = productTargets(
    readFileSync(
      new URL('../../infra-shared/tofu/envs/prd.tfvars.json', import.meta.url),
      'utf8'
    ),
    required('PRODUCT_IDENTITY_JSON')
  );
  const call = cloudflare(required('CLOUDFLARE_API_TOKEN'));
  const deployments = `/accounts/${required('CLOUDFLARE_ACCOUNT_ID')}/workers/scripts/${workerName}/deployments`;
  const run = releaseRunReader(repository, token, required('GITHUB_RUN_ID'));
  const outcome = await waitForRelease({
    readBuildJobs: run.jobs,
    readArtifacts: run.artifacts,
    isSuperseded: async () =>
      !currentWebSource(
        await compareGithub(repository, token, commit, 'main')
      ) &&
      !productionHasWaited(
        deploymentsOf(await call('GET', deployments)),
        releaseTime.now()
      ),
    now: releaseTime.now,
    sleep: releaseTime.sleep,
  });
  if (outcome.kind === 'skipped') {
    writeLine(`Skipped ${commit}: ${outcome.reason}.`);
    return;
  }
  appendFileSync(
    required('GITHUB_OUTPUT'),
    `artifact_id=${outcome.artifactId}\nartifact_sha256=${outcome.sha256}\n`
  );
}

if (import.meta.main) {
  await main();
}

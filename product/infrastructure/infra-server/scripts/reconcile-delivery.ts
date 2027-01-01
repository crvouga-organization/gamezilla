// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { deploymentsOf, latestDeployment } from '../src/cloudflare-wire.ts';
import {
  decision,
  mobileCommit,
  productionState,
} from '../src/production-state.ts';
import { parseCrons } from '../src/promotion.ts';
import { releaseFile, sendReleaseRequest } from '../src/release-context.ts';
import { productTargets } from '../src/release-health.ts';
import { affectsWebDeployment } from '../src/release-inputs.ts';
import { fieldOf } from '../src/wire-shape.ts';
import { releaseTime } from './cli-runtime.ts';
import { reconcileSchedules } from './promote.ts';
import { cloudflare, required } from './rollback.ts';

function git(...args: string[]) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

function committed(commit: string) {
  return Number(git('show', '-s', '--format=%ct', commit)) * 1000;
}

export function mobileInputs() {
  const workflow: unknown = Bun.YAML.parse(
    readFileSync(
      new URL(
        '../../../../.github/workflows/deploy-mobile-ota.yml',
        import.meta.url
      ),
      'utf8'
    )
  );
  const paths = fieldOf(fieldOf(fieldOf(workflow, 'on'), 'push'), 'paths');
  if (!Array.isArray(paths) || !paths.length)
    throw new Error('Missing mobile paths');
  const globs = paths.map((path: unknown) => {
    if (typeof path !== 'string' || path.startsWith('!'))
      throw new Error('Invalid mobile input patterns');
    return new Bun.Glob(path);
  });
  return (path: string) => globs.some((glob) => glob.match(path));
}

async function readMobile(host: string) {
  const lane = required('NATIVE_LANE');
  const response = await sendReleaseRequest(
    new URL('/api/mobile-update/' + lane, host).href,
    { method: 'POST', redirect: 'error', signal: releaseTime.timeout(10000) }
  );
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error('Cannot resolve production mobile update');
  const live = mobileCommit(lane, await response.json());
  return {
    live,
    observed: live,
    contained: false,
    releasedAt: undefined,
    reconcile: undefined,
  };
}

async function readWeb(worker: string) {
  const call = cloudflare(required('CLOUDFLARE_API_TOKEN'));
  const path =
    '/accounts/' +
    required('CLOUDFLARE_ACCOUNT_ID') +
    '/workers/scripts/' +
    worker;
  const history = deploymentsOf(await call('GET', path + '/deployments'));
  const state = productionState(history);
  return {
    ...state,
    reconcile: async () =>
      reconcileSchedules(
        call,
        path,
        parseCrons(
          await (
            await releaseFile(
              required('GITHUB_REPOSITORY'),
              required('GITHUB_TOKEN'),
              state.live,
              'apps/stack/wrangler.toml'
            )
          ).text()
        ),
        latestDeployment(history)
      ),
  };
}

export function changedPaths(base: string, desired: string) {
  return git('diff', '--no-renames', '--name-only', '-z', base, desired, '--')
    .split('\0')
    .filter(Boolean);
}

async function reconcile() {
  const component = required('COMPONENT');
  if (component !== 'web' && component !== 'mobile-ota')
    throw new Error('Unknown publisher');
  const targets = productTargets(
    readFileSync(
      new URL('../../infra-shared/tofu/envs/prd.tfvars.json', import.meta.url),
      'utf8'
    ),
    required('PRODUCT_IDENTITY_JSON')
  );
  const state =
    component === 'web'
      ? await readWeb(targets.workerName)
      : await readMobile(new URL('/api', targets.healthUrls[0]).href);
  const desired = git('rev-parse', 'HEAD').trim();
  if (state) git('merge-base', '--is-ancestor', state.observed, desired);
  const paths = state ? changedPaths(state.observed, desired) : [];
  const result = state
    ? decision(
        state,
        paths,
        component === 'web' ? affectsWebDeployment : mobileInputs()
      )
    : 'publish';
  report(component, desired, state, result);
  if (result !== 'publish') await state?.reconcile?.();
}
function report(
  component: string,
  desired: string,
  state:
    | Awaited<ReturnType<typeof readWeb>>
    | Awaited<ReturnType<typeof readMobile>>,
  result: string
) {
  const latency =
    state?.releasedAt === undefined
      ? 'unknown'
      : String(Math.max(0, state.releasedAt - committed(state.live)));
  const age =
    result === 'publish'
      ? Math.max(0, releaseTime.now() - committed(desired))
      : 0;
  appendFileSync(
    required('GITHUB_STEP_SUMMARY'),
    [
      '### ' + component + ' · ' + result,
      'Desired ' +
        desired +
        ' · live ' +
        (state?.live ?? 'absent') +
        ' · last published ' +
        (state?.observed ?? 'absent'),
      'Merge to live (ms) ' +
        latency +
        ' · pending head age (ms) ' +
        String(age),
      '',
    ].join('\n\n')
  );
  if (result === 'publish')
    appendFileSync(required('GITHUB_OUTPUT'), 'publish=true\n');
}

if (import.meta.main) await reconcile();

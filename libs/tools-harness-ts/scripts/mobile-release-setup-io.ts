// @io-wall-ok filesystem process
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { command } from '@pkgs/os-server-ts/setup-command';
import { SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  parseMobileIdentityJson,
  MOBILE_RELEASE_SPEC as spec,
} from './mobile-release-config';

export const internal = spec.envs.internal;
export type Project = Awaited<ReturnType<typeof project>>;
export async function project(token: string) {
  const env: Record<string, string> = token ? { GH_TOKEN: token } : {};
  const gh = (args: string[], input = '') =>
    command(['gh', ...args], {
      env,
      input,
      failure:
        'Check GitHub CLI access, repository permissions and the requested environment.',
    });
  const repo = await gh([
    'repo',
    'view',
    '--json',
    'nameWithOwner',
    '--jq',
    '.nameWithOwner',
  ]);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
    throw new SetupError('Check the GitHub repository remote.');
  const variable = (name: string, environment?: string) =>
    gh([
      'variable',
      'get',
      name,
      '--repo',
      repo,
      ...(environment ? ['--env', environment] : []),
    ]);
  const raw = await variable('PRODUCT_IDENTITY_JSON');
  const identity = parseMobileIdentityJson(raw);
  if (
    identity.sourceRepository.toLowerCase() !== repo.toLowerCase() ||
    !/^[-a-z0-9]+$/.test(identity.namespace)
  )
    throw new SetupError(
      'Check PRODUCT_IDENTITY_JSON against the repository and namespace.'
    );
  const vault = join(
    homedir(),
    '.config',
    identity.namespace + '-mobile-signing'
  );
  function prepareVault() {
    mkdirSync(vault, { mode: 0o700, recursive: true });
    chmodSync(vault, 0o700);
  }
  return {
    repo,
    gh,
    identity,
    raw,
    variable,
    vault,
    prepareVault,
    ...storage(repo, gh, variable),
  };
}
function storage(
  repo: string,
  gh: (args: string[], input?: string) => Promise<string>,
  variable: (name: string, environment?: string) => Promise<string>
) {
  async function save(name: string, value: string, environment?: string) {
    if ((await variable(name, environment).catch(() => undefined)) === value)
      return;
    const flags = [
      '--repo',
      repo,
      ...(environment ? ['--env', environment] : []),
    ];
    await gh(['variable', 'set', name, ...flags], value);
    if ((await variable(name, environment)) !== value)
      throw new SetupError(
        'Check GitHub variable ' + name + ' before continuing.'
      );
  }
  async function secrets(values: Record<string, string>) {
    for (const [name, value] of Object.entries(values))
      await gh(
        ['secret', 'set', name, '--repo', repo, '--env', internal],
        value
      );
    const names = await secretNames();
    if (Object.keys(values).some((name) => !names.includes(name)))
      throw new SetupError('GitHub could not verify all signing secret names.');
  }
  async function secretNames() {
    return (
      await gh([
        'secret',
        'list',
        '--repo',
        repo,
        '--env',
        internal,
        '--json',
        'name',
        '--jq',
        '.[].name',
      ])
    ).split(/\r?\n/);
  }
  return { save, secrets, secretNames };
}

export async function protect(p: Project, name: string, create: boolean) {
  const path = 'repos/' + p.repo + '/environments/' + name;
  const api = (...args: string[]) => p.gh(['api', ...args]);
  const names = await api(
    'repos/' + p.repo + '/environments?per_page=100',
    '--jq',
    '.environments[].name'
  );
  if (!names.split(/\r?\n/).includes(name)) {
    if (!create || names.split(/\r?\n/).length >= 100)
      throw new SetupError(
        'Create a main-only ' + name + ' environment in GitHub first.'
      );
    await api(
      '-X',
      'PUT',
      path,
      '-F',
      'can_admins_bypass=false',
      '-F',
      'deployment_branch_policy[protected_branches]=false',
      '-F',
      'deployment_branch_policy[custom_branch_policies]=true'
    );
    await api(
      '-X',
      'POST',
      path + '/deployment-branch-policies',
      '-f',
      'name=main',
      '-f',
      'type=branch'
    );
  }
  const safe = await api(
    path,
    '--jq',
    '.can_admins_bypass == false and .deployment_branch_policy.custom_branch_policies == true'
  );
  const main = await api(
    path + '/deployment-branch-policies',
    '--jq',
    '.total_count == 1 and .branch_policies[0].type == "branch" and .branch_policies[0].name == "main"'
  );
  if (safe !== 'true' || main !== 'true')
    throw new SetupError(
      'Restrict ' +
        name +
        ' to the main branch and disable administrator bypass in GitHub.'
    );
}

export async function dispatch(p: Project, allowBoth: boolean) {
  const pending = await p.gh([
    'run',
    'list',
    '--repo',
    p.repo,
    '--workflow',
    'mobile.yml',
    '--branch',
    'main',
    '--event',
    'workflow_dispatch',
    '--json',
    'status,databaseId',
    '--jq',
    '[.[] | select(.status != "completed")][0].databaseId // empty',
  ]);
  if (pending) {
    if (!/^\d+$/.test(pending))
      throw new SetupError('Check existing Mobile runs before retrying.');
    return pending;
  }
  const workflow = await p.gh([
    'workflow',
    'view',
    'mobile.yml',
    '--repo',
    p.repo,
    '--ref',
    'main',
    '--yaml',
  ]);
  const only = /^ +testflight_only:/m.test(workflow);
  if (!only && !allowBoth)
    throw new SetupError(
      'The main branch still runs both mobile jobs. Allow both or merge the TestFlight-only workflow first.'
    );
  await p.gh(
    [
      'workflow',
      'run',
      'mobile.yml',
      '--repo',
      p.repo,
      '--ref',
      'main',
      '--json',
    ],
    only ? '{"testflight_only":true}' : '{}'
  );
  return '';
}

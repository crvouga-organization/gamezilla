#!/usr/bin/env bun
// @io-wall-ok process filesystem environment
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GITHUB_REPOSITORY } from '@product/infra-shared/global';
import {
  canManageOrganization,
  isAttachmentPages,
  isConfigurationDefaults,
  isConfigurations,
  isDefaultSetup,
  isGithubSecurity,
  isRepositoryPages,
  type OrganizationSecurity,
  organizationSecurityChanges,
  ownerOf,
  repositorySecurityChanges,
  type SecurityChange,
} from '../src/github-security.ts';
import { type Guard, oneOf, parseShape } from '../src/wire-shape.ts';
import { writeLine } from './cli-runtime.ts';

const SOURCE = join(
  import.meta.dirname,
  '../../infra-shared/tofu/github-security.json'
);
const MAX_ROUNDS = 3;
const isCommand = oneOf(['plan', 'apply', 'drift']);

function gh(args: readonly string[], input?: string): string {
  const token = process.env['GITHUB_ADMIN_TOKEN'];
  const run = spawnSync('gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 50_000_000,
    timeout: 60_000,
    env: token ? { ...process.env, GH_TOKEN: token } : process.env,
    ...(input === undefined ? {} : { input }),
  });
  if (run.status !== 0)
    throw new Error(
      `gh api ${args.join(' ')} failed: ${run.stderr || String(run.error)}`
    );
  return run.stdout;
}

function read<T>(guard: Guard<T>, ...args: readonly string[]): T {
  return parseShape(guard, JSON.parse(gh(args)), args.join(' '));
}

function readPages<T>(guard: Guard<T>, path: string): T {
  return read(guard, '--paginate', '--slurp', `${path}?per_page=100`);
}

const desired = parseShape(
  isGithubSecurity,
  JSON.parse(readFileSync(SOURCE, 'utf8')),
  SOURCE
);
const repository = process.env['GITHUB_REPOSITORY'] ?? GITHUB_REPOSITORY;
const owner = ownerOf(repository);

function observeOrganization(): OrganizationSecurity {
  const root = `orgs/${owner}/code-security/configurations`;
  const configurations = read(isConfigurations, `${root}?per_page=100`);
  const live = configurations.find(
    (entry) => entry.name === desired.organization.configuration['name']
  );
  return {
    configurations,
    defaults: read(isConfigurationDefaults, `${root}/defaults`),
    attachments:
      live === undefined
        ? []
        : readPages(
            isAttachmentPages,
            `${root}/${String(live.id)}/repositories`
          ).flat(),
    repositories: readPages(isRepositoryPages, `orgs/${owner}/repos`).flat(),
  };
}

function pendingChanges(organization: boolean): readonly SecurityChange[] {
  const setup = read(
    isDefaultSetup,
    `repos/${repository}/code-scanning/default-setup`
  );
  return [
    ...repositorySecurityChanges(desired, repository, setup.state),
    ...(organization
      ? organizationSecurityChanges(desired, repository, observeOrganization())
      : []),
  ];
}

function applyChange(change: SecurityChange): void {
  writeLine(`[github-security] ${change.summary}`);
  gh(
    ['--method', change.method, change.path, '--input', '-'],
    JSON.stringify(change.body)
  );
}

function applyAll(organization: boolean): void {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const changes = pendingChanges(organization);
    if (changes.length === 0) {
      writeLine('[github-security] settings match the configuration');
      return;
    }
    for (const change of changes) applyChange(change);
  }
  if (pendingChanges(organization).length > 0)
    throw new Error('GitHub security settings did not converge');
}

function main(): void {
  const command = parseShape(isCommand, process.argv[2], 'command');
  if (process.argv.slice(3).join(' ') !== '--stack bootstrap')
    throw new Error('GitHub security settings belong to --stack bootstrap');
  const permitted = canManageOrganization(gh(['--include', 'rate_limit']));
  if (!permitted)
    writeLine(
      '::warning::The GitHub token lacks admin:org. Organization security settings are not managed until that scope is added.'
    );
  if (command === 'apply') {
    applyAll(permitted);
    return;
  }
  const changes = pendingChanges(command === 'plan' || permitted);
  for (const change of changes)
    writeLine(`[github-security] ${command}: ${change.summary}`);
  if (changes.length === 0)
    writeLine('[github-security] settings match the configuration');
  if (command === 'drift' && changes.length > 0) process.exitCode = 1;
}

main();

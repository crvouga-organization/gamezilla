#!/usr/bin/env bun
import { command } from '@platform/os-server/setup-command';
import { field, SetupError } from '@platform/os-server/tool-form';
// @io-wall-ok process environment timers
import { cliHttp } from '@product/infra-secrets-shared/cli-io';
import {
  TURBO_API,
  TURBO_TEAM,
} from '@product/infra-secrets-shared/turbo-token';

import { storeCacheToken } from './cache-token-file';
export async function configureAccess(github: string, cache: string) {
  if (cache) {
    const response = await cliHttp
      .fetch(TURBO_API + '/v8/artifacts/status?slug=' + TURBO_TEAM, {
        headers: { Authorization: 'Bearer ' + cache },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      .catch(() => null);
    if (!response?.ok)
      throw new SetupError(
        'Cannot verify remote cache access. Check your connection and Vercel token for ' +
          TURBO_TEAM +
          '.'
      );
  }
  if (github) {
    await command(
      ['gh', 'api', 'user', '--hostname', 'github.com', '--silent'],
      {
        env: { GH_TOKEN: github },
        failure:
          'GitHub could not verify the token. Check the token and your connection.',
      }
    );
    await command(
      [
        'gh',
        'auth',
        'login',
        '--hostname',
        'github.com',
        '--git-protocol',
        'https',
        '--with-token',
      ],
      {
        input: github,
        failure: 'GitHub rejected the token. Check its permissions.',
      }
    );
  }
  await command(
    ['gh', 'auth', 'status', '--active', '--hostname', 'github.com'],
    { failure: 'Provide a valid GitHub token or configure GH_TOKEN.' }
  );
  if (cache) storeCacheToken(cache);
}
export function workspaceTool() {
  return {
    agent: {
      inputs: { github: 'string', cache: 'string' },
      writes: 'Configure GitHub and remote cache credentials on this host.',
    } as const,
    title: 'Workspace access',
    view: () => ({ task: 'workspace-access' }) as const,
    async submit(form: FormData) {
      await configureAccess(
        field(form, 'github'),
        field(form, 'cache') || process.env['TURBO_TOKEN'] || ''
      );
      return {
        done: true,
        data: { configured: true },
        content: 'Workspace access configured.',
      };
    },
  };
}

if (import.meta.main) {
  if (process.argv.includes('--apply'))
    await configureAccess('', process.env['TURBO_TOKEN'] ?? '');
  else throw new SetupError('Automation requires --apply.');
}

#!/usr/bin/env bun
// @io-wall-ok process environment timers
import { cliHttp } from '@libs/secrets-shared-ts/cli-io';
import { TURBO_API, TURBO_TEAM } from '@libs/secrets-shared-ts/turbo-token';
import { command } from '@pkgs/os-server-ts/setup-command';
import { field, SetupError } from '@pkgs/os-server-ts/tool-form';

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
    view: () =>
      `<h3>1. Check GitHub access</h3><p>Leave this blank to use your existing login. To switch accounts, <a href="https://github.com/settings/tokens/new?description=Workspace&amp;scopes=repo,read:org,gist" target="_blank">create a GitHub token</a> with repo, read:org and gist access. Choose an expiration and copy the token here.</p>
      <label>GitHub token<input name="github" type="password"></label><small>GitHub CLI may store the token in a local file if the keychain is unavailable.</small>
      <h3>2. Connect remote caching (optional)</h3><p>Open <a href="https://vercel.com/account/tokens" target="_blank">Vercel Access Tokens</a>, create a token for your team and copy it here. Turborepo saves it in a local config file.</p>
      <label>Vercel token<input type="password" name="cache"></label><button>Configure access</button>`,
    async submit(form: FormData) {
      await configureAccess(
        field(form, 'github'),
        field(form, 'cache') || process.env['TURBO_TOKEN'] || ''
      );
      return {
        done: true,
        data: { configured: true },
        html: '<p>Workspace access configured.</p>',
      };
    },
  };
}

if (import.meta.main) {
  if (process.argv.includes('--apply'))
    await configureAccess('', process.env['TURBO_TOKEN'] ?? '');
  else throw new SetupError('Automation requires --apply.');
}

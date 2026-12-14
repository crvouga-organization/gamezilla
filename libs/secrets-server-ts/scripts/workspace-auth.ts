#!/usr/bin/env bun
// @io-wall-ok process environment
import { command } from '@pkgs/os-server-ts/setup-command';
import { field, SetupError } from '@pkgs/os-server-ts/tool-form';

import { storeCacheToken } from './cache-token-file';
export async function configureAccess(github: string, cache: string) {
  if (github)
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
      '<p>Use existing host credentials or save replacements on this host. GitHub CLI can fall back to a local file if no keychain is available. Turborepo stores its token in a local config file.</p><label><a href="https://github.com/settings/tokens/new" target="_blank">GitHub token</a> with repo, read:org and gist access<input name="github" type="password"></label><label>Optional <a href="https://vercel.com/account/tokens" target="_blank">Vercel remote cache token</a><input type="password" name="cache"></label><button>Configure access</button>',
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

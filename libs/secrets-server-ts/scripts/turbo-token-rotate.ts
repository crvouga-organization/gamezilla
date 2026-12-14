#!/usr/bin/env bun
import { LOCAL_SECRETS_ENV, secretsEnv } from '@libs/infra-shared-ts/envs';
// @io-wall-ok process filesystem
import { NAMESPACE } from '@libs/product-identity-shared-ts/product-identity';
import { fieldOf, stringOf } from '@libs/secrets-server-ts/json-shape';
import {
  exportOwnSecretsLive,
  setSecretIn,
} from '@libs/secrets-server-ts/secrets-io';
import { validateSecretOrError } from '@libs/secrets-shared-ts/secret';
import { SHARED_SECRETS_ENV } from '@libs/secrets-shared-ts/shared-secrets';
import { TURBO_TEAM, TURBO_TOKEN } from '@libs/secrets-shared-ts/turbo-token';
import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { storeCacheToken } from './cache-token-file';

const name = NAMESPACE + ' turbo remote cache (' + TURBO_TEAM + ')';
function vercel(...args: string[]) {
  return command(['vercel', ...args, '--non-interactive'], {
    failure:
      'Vercel request failed. Check VERCEL_TOKEN and team access, or supply an existing cache token.',
  });
}
async function mint() {
  const tokens = fieldOf(
    JSON.parse(await vercel('tokens', 'list', '--json')),
    'tokens'
  );
  if (!Array.isArray(tokens))
    throw new SetupError('Check the Vercel CLI version.');
  const earlier = tokens
    .filter((t) => fieldOf(t, 'name') === name)
    .map((t) => stringOf(fieldOf(t, 'id')));
  const result: unknown = JSON.parse(
    await vercel('tokens', 'create', name, '--json', '--scope', TURBO_TEAM)
  );
  const value = stringOf(fieldOf(result, 'bearerToken')).trim();
  const id = stringOf(fieldOf(fieldOf(result, 'token'), 'id'));
  if (!value || !id)
    throw new SetupError('Check the new token on Vercel before retrying.');
  return { value, id, earlier };
}
export async function rotate(value: string, github: string, local: boolean) {
  const created = value ? undefined : await mint();
  const token = created?.value ?? value;
  try {
    const error = await validateSecretOrError(TURBO_TOKEN, {
      env: secretsEnv(LOCAL_SECRETS_ENV),
      secretValue: token,
      secrets: await exportOwnSecretsLive(SHARED_SECRETS_ENV),
    });
    if (error !== null) throw new SetupError('Invalid token.');
    await setSecretIn(SHARED_SECRETS_ENV, TURBO_TOKEN.name, token, github);
  } catch {
    if (created) await vercel('tokens', 'remove', created.id);
    throw new SetupError(
      'Token was not saved. Verify Vercel scope and GitHub secret access.'
    );
  }
  try {
    if (local) storeCacheToken(token);
    for (const id of created?.earlier ?? [])
      await vercel('tokens', 'remove', id);
  } catch {
    return {
      failed: true,
      message:
        'GitHub updated. Check local configuration and remove earlier tokens at Vercel before another rotation.',
    };
  }
  return { failed: false, message: 'GitHub cache token updated.' };
}

export function rotationTool() {
  return {
    agent: {
      inputs: {
        github: 'string',
        token: 'string',
        rotate: 'boolean',
        local: 'boolean',
      },
      notes:
        'Supply token or set rotate to true. local also updates this host.',
      writes:
        'Update GitHub cache token. Rotation revokes prior managed tokens.',
    } as const,
    title: 'Remote cache token',
    view: () =>
      `<h3>1. Choose one way to update the token</h3>
      <label><input type="checkbox" name="rotate">Create and rotate automatically</label>
      <p>This uses the host’s Vercel CLI. After saving, it revokes older tokens named <code>${escape(name)}</code>.</p>
      <label>Or paste a Vercel token<small>Open <a href="https://vercel.com/account/tokens" target="_blank">Access Tokens</a>. Choose scope <code>${escape(TURBO_TEAM)}</code>, set an expiration and copy the new token.</small><input type="password" name="token"></label>
      <h3>2. Save to GitHub</h3>
      <label>GitHub token (optional)<small>Leave blank if this host is signed in. Otherwise use a <a target="_blank" href="https://github.com/settings/personal-access-tokens/new">token with secret write access</a>.</small><input type="password" name="github"></label>
      <label><input type="checkbox" name="local">Also save to this host’s Turborepo config</label><button>Update token</button>`,
    async submit(form: FormData) {
      const token = field(form, 'token');
      if (Boolean(token) === form.has('rotate'))
        throw new SetupError('Provide a token or choose automatic rotation.');
      const result = await rotate(
        token,
        field(form, 'github'),
        form.has('local')
      );
      return {
        done: true,
        failed: result.failed,
        data: { message: result.message },
        html: '<p>' + escape(result.message) + '</p>',
      };
    },
  };
}

if (import.meta.main) {
  const stdin = process.argv.includes('--stdin');
  if (
    stdin ||
    process.argv.includes('--no-login') ||
    process.argv.includes('--apply')
  ) {
    if (stdin && process.stdin.isTTY)
      throw new SetupError('Pipe machine input to --stdin.');
    const token = stdin ? (await Bun.stdin.text()).trim() : '';
    if (stdin && !token) throw new SetupError('Missing token.');
    const result = await rotate(token, '', process.argv.includes('--local'));
    process.stdout.write(result.message + '\n');
    if (result.failed) process.exitCode = 1;
  } else throw new SetupError('Automation requires --apply or --stdin.');
}

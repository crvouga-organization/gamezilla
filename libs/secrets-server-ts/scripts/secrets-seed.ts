#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import {
  LOCAL_SECRETS_ENV,
  type SecretsEnv,
  secretsEnv,
} from '@libs/infra-shared-ts/envs';
import { GITHUB_REPOSITORY } from '@libs/infra-shared-ts/global';
import { SECRETS } from '@libs/secrets-server-ts/registry';
import {
  exportSecretsMapLive,
  setSecretIn,
} from '@libs/secrets-server-ts/secrets-io';
import type { Secret } from '@libs/secrets-shared-ts/secret';
import { validateSecretOrError } from '@libs/secrets-shared-ts/secret';
import {
  isSharedSecret,
  SHARED_SECRETS_ENV,
} from '@libs/secrets-shared-ts/shared-secrets';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';

type SeedArgs = {
  readonly env: SecretsEnv;
  readonly force: boolean;
  readonly names: readonly string[];
};

function parseArgs(argv: readonly string[]): SeedArgs {
  let env = (process.env['SECRETS_ENV'] ?? LOCAL_SECRETS_ENV).trim();
  let force = false;
  let awaitingEnvValue = false;
  const names: string[] = [];
  for (const arg of argv) {
    if (awaitingEnvValue) {
      env = arg;
      awaitingEnvValue = false;
    } else if (arg === '--force') force = true;
    else if (arg === '--env') awaitingEnvValue = true;
    else if (arg.startsWith('--env=')) env = arg.slice('--env='.length);
    else if (arg !== '--') names.push(arg);
  }
  if (awaitingEnvValue) env = '';
  return { env: secretsEnv(env), force, names };
}

function selectSecrets(
  args: SeedArgs,
  stored: ReadonlyMap<string, string>
): readonly Secret[] {
  if (args.names.length > 0) {
    return args.names.map((name) => {
      const secret = SECRETS.find((s) => s.name === name);
      if (secret === undefined) {
        throw new Error(`${name} is not in the secrets registry`);
      }
      return secret;
    });
  }
  return SECRETS.filter(
    (s) =>
      s.managedBy === null && (stored.get(s.name) ?? '').trim().length === 0
  );
}

export async function seed(
  args: SeedArgs,
  values: FormData,
  completed = new Set<string>()
) {
  const stored = new Map(await exportSecretsMapLive(args.env.env));
  const targets = selectSecrets(args, stored).filter(
    (s) =>
      !completed.has(s.name) &&
      (args.force || !stored.get(s.name)?.trim()) &&
      field(values, s.name)
  );
  if (!targets.length)
    throw new SetupError(
      'Enter a missing value or choose Cancel. Use --force for existing values.'
    );
  for (const s of targets) stored.set(s.name, field(values, s.name));
  for (const s of targets) {
    const error = await validateSecretOrError(s, {
      env: args.env,
      secretValue: field(values, s.name),
      secrets: stored,
    });
    if (error !== null)
      throw new SetupError(
        'Check ' + s.name + ' and related fields. Nothing was written.'
      );
  }
  for (const s of targets) {
    try {
      await setSecretIn(
        isSharedSecret(s.name) ? SHARED_SECRETS_ENV : args.env.env,
        s.name,
        field(values, s.name),
        field(values, '_token')
      );
      completed.add(s.name);
    } catch {
      throw new SetupError(
        'Could not write ' +
          s.name +
          '. Verify GitHub access. Already saved fields are omitted.'
      );
    }
  }
}

export async function seedTool(env: string) {
  const args = parseArgs(['--env', env]);
  const stored = await exportSecretsMapLive(args.env.env);
  const targets = selectSecrets(args, stored).filter(
    (s) => args.force || !stored.get(s.name)?.trim()
  );
  const completed = new Set<string>();
  return {
    agent: {
      inputs: {
        _token: 'string',
        ...Object.fromEntries(targets.map((s) => [s.name, 'string' as const])),
      },
      notes: 'Supply missing values. _token overrides GitHub authentication.',
      writes:
        'Save ' +
        args.env.githubEnvironment +
        ' values. Shared entries may target production or the repository.',
    } as const,
    title: 'GitHub secrets and variables',
    view: () =>
      `<dl><dt>Repository</dt><dd><code>${escape(GITHUB_REPOSITORY)}</code></dd><dt>Environment</dt><dd><code>${escape(args.env.githubEnvironment)}</code></dd></dl>
      <p>Click a field name to select it for copying. Paste only the values you want to replace. Blank fields are skipped. Shared values go to production or the repository.</p>` +
      targets
        .filter((s) => !completed.has(s.name))
        .map(
          (s) =>
            '<p><code>' +
            escape(s.name) +
            '</code>' +
            (s.managedBy ? ' (normally managed by infrastructure)' : '') +
            '<input type="password" aria-label="' +
            escape(s.name) +
            '" name="' +
            escape(s.name) +
            '" autocomplete="new-password"><small>' +
            escape(s.hint) +
            '</small></p>'
        )
        .join('') +
      (targets.length
        ? '<label>Optional <a target="_blank" href="https://github.com/settings/personal-access-tokens/new">GitHub token</a> if the host is signed out<input type="password" name="_token"></label><button>Save supplied values</button>'
        : '<p>No missing fields.</p><button>Finish</button>'),
    async submit(data: FormData) {
      if (targets.length) await seed(args, data, completed);
      return {
        done: true,
        data: { saved: [...completed] },
        html: '<p>Saved ' + completed.size + ' values.</p>',
      };
    },
  };
}
if (import.meta.main) {
  const argv = process.argv.slice(2);
  if (!argv.includes('--stdin'))
    throw new SetupError('Automation requires --stdin and one name.');
  const args = parseArgs(argv.filter((a) => a !== '--stdin'));

  if (process.stdin.isTTY)
    throw new SetupError('Pipe machine input to --stdin.');
  if (args.names.length !== 1)
    throw new SetupError('Use --stdin with one name.');
  const form = new FormData();
  form.set(args.names[0] ?? '', await Bun.stdin.text());
  await seed(args, form);
}

#!/usr/bin/env bun
import { field, SetupError } from '@platform/os-server/tool-form';
import { SECRETS } from '@product/infra-secrets-server/registry';
import {
  exportSecretsMapLive,
  setSecretIn,
} from '@product/infra-secrets-server/secrets-io';
import type { Secret } from '@product/infra-secrets-shared/secret';
import { validateSecretOrError } from '@product/infra-secrets-shared/secret';
import {
  isSharedSecret,
  SHARED_SECRETS_ENV,
} from '@product/infra-secrets-shared/shared-secrets';
// @io-wall-ok filesystem process environment
import {
  LOCAL_SECRETS_ENV,
  type SecretsEnv,
  secretsEnv,
} from '@product/infra-shared/envs';
import { GITHUB_REPOSITORY } from '@product/infra-shared/global';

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
      ({
        task: 'configure-secrets',
        repo: GITHUB_REPOSITORY,
        environment: args.env.githubEnvironment,
        entries: targets
          .filter((s) => !completed.has(s.name))
          .map((s) => ({
            name: s.name,
            hint: s.hint,
            managed: Boolean(s.managedBy),
          })),
        requested: targets.length > 0,
      }) as const,
    async submit(data: FormData) {
      if (targets.length) await seed(args, data, completed);
      return {
        done: true,
        data: { saved: [...completed] },
        content: 'Saved ' + completed.size + ' values.',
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

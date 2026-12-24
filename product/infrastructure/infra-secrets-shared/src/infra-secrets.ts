// @io-wall-ok clock timers random network environment
import { GITHUB_REPOSITORY } from '@product/infra-shared/global';
import { probeIssueWrite } from './feedback-secrets';
import type { SecretInput } from './secret';
import { requireNonEmpty, Secret } from './secret';

async function validateMinLength(
  input: SecretInput,
  name: string,
  min: number
): Promise<void> {
  requireNonEmpty(input.secretValue, name);
  if (input.secretValue.trim().length < min) {
    throw new Error(`${name} must be at least ${String(min)} characters`);
  }
}

export const TOFU_STATE_PASSPHRASE = new Secret({
  name: 'TOFU_STATE_PASSPHRASE',
  hint: [
    'Passphrase OpenTofu derives the state/plan encryption key from (pbkdf2 → AES-GCM).',
    'Generate once: openssl rand -base64 48. Losing it makes the state unreadable;',
    'rotating it needs an OpenTofu `fallback` key block. Never pushed to a Worker.',
  ].join('\n'),
  validate: (input) => validateMinLength(input, 'TOFU_STATE_PASSPHRASE', 32),
});

export const TOFU_STATE_ACCESS_KEY_ID = new Secret({
  name: 'TOFU_STATE_ACCESS_KEY_ID',
  hint: [
    'R2 S3 access key id for the OpenTofu state bucket (global.tfvars.json `state.bucket`).',
    'Written by `bun run infra:bootstrap` (product/infrastructure/infra-shared/tofu/modules/state).',
  ].join('\n'),
  managedBy: 'tofu',
  validate: (input) => validateMinLength(input, 'TOFU_STATE_ACCESS_KEY_ID', 16),
});

export const TOFU_STATE_SECRET_ACCESS_KEY = new Secret({
  name: 'TOFU_STATE_SECRET_ACCESS_KEY',
  hint: 'R2 S3 secret access key paired with TOFU_STATE_ACCESS_KEY_ID (written by `bun run infra:bootstrap`).',
  managedBy: 'tofu',
  validate: (input) =>
    validateMinLength(input, 'TOFU_STATE_SECRET_ACCESS_KEY', 32),
});

export const PLANETSCALE_SERVICE_TOKEN_ID = new Secret({
  name: 'PLANETSCALE_SERVICE_TOKEN_ID',
  hint: "PlanetScale service token id. OpenTofu creates each environment's Postgres database with it. Account-wide, shared.",
  validate: (input) =>
    validateMinLength(input, 'PLANETSCALE_SERVICE_TOKEN_ID', 8),
});

export const PLANETSCALE_SERVICE_TOKEN = new Secret({
  name: 'PLANETSCALE_SERVICE_TOKEN',
  hint: 'PlanetScale service token paired with PLANETSCALE_SERVICE_TOKEN_ID. Account-wide, shared. Never pushed to a Worker.',
  validate: (input) =>
    validateMinLength(input, 'PLANETSCALE_SERVICE_TOKEN', 16),
});

export const GITHUB_ADMIN_TOKEN = new Secret({
  name: 'GITHUB_ADMIN_TOKEN',
  hint: 'Repository administration for OpenTofu bootstrap and policy. Never deployed to the API Worker.',
  validate: (input) => validateMinLength(input, 'GITHUB_ADMIN_TOKEN', 20),
});

export const FEEDBACK_GITHUB_TOKEN = new Secret({
  name: 'FEEDBACK_GITHUB_TOKEN',
  hint:
    'Dedicated token for bug reports with Issues write permission only on ' +
    GITHUB_REPOSITORY +
    '.',
  optional: true,
  pushToApiWorker: true,
  validate: async (input) => {
    await validateMinLength(input, 'FEEDBACK_GITHUB_TOKEN', 20);
    const token = input.secretValue.trim();
    if (token === input.secrets.get('GITHUB_ADMIN_TOKEN')?.trim())
      throw new Error('Feedback requires a separate issue-only credential');
    await probeIssueWrite(token, GITHUB_REPOSITORY);
  },
});

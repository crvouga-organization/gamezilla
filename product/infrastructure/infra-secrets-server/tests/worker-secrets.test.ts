import { expect, spyOn, test } from 'bun:test';
import { envFile } from '@product/infra-shared/envs';
import { getApiWorkerSecrets } from '@product/infra-secrets-server/registry';
import { releaseWorkerSecrets } from '@product/infra-secrets-server/worker-secrets';

const production = envFile('prd');
const values = Object.fromEntries(
  getApiWorkerSecrets().map((entry) => [entry.name, 'fixture-value'])
);
const admin = 'administration-only-token';
const dedicated = 'dedicated-issue-only-token';

test('production refuses missing feedback credentials or the administrator before upload', async () => {
  for (const token of [undefined, '   ', admin]) {
    await expect(
      releaseWorkerSecrets(production, {
        ...values,
        GITHUB_ADMIN_TOKEN: admin,
        FEEDBACK_GITHUB_TOKEN: token,
      })
    ).rejects.toThrow(/FEEDBACK_GITHUB_TOKEN|separate issue-only credential/);
  }
});

test('production requires the exact outgoing credential to pass the issue probe', async () => {
  const input = {
    ...values,
    FEEDBACK_GITHUB_TOKEN: dedicated,
    GITHUB_ADMIN_TOKEN: admin,
  };
  const entry = getApiWorkerSecrets().find(
    (secret) => secret.name === 'FEEDBACK_GITHUB_TOKEN'
  );
  if (!entry) throw new Error('Missing feedback credential registration');
  const probe = spyOn(entry, 'validate');
  try {
    probe.mockRejectedValueOnce(new Error('issue destination refused'));
    await expect(releaseWorkerSecrets(production, input)).rejects.toThrow(
      'issue destination refused'
    );
    probe.mockResolvedValueOnce(undefined);
    const payload = await releaseWorkerSecrets(production, input);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(probe.mock.calls[1]?.[0].secretValue).toBe(dedicated);
    expect(payload['FEEDBACK_GITHUB_TOKEN']).toBe(dedicated);
    expect(Object.values(payload)).not.toContain(admin);
  } finally {
    probe.mockRestore();
  }
});

test('nonproduction still supports local feedback without GitHub access', async () => {
  const payload = await releaseWorkerSecrets(
    { ...production, protection: 'standard' },
    { ...values, FEEDBACK_GITHUB_TOKEN: '' }
  );
  expect(payload['FEEDBACK_GITHUB_TOKEN']).toBeUndefined();
});

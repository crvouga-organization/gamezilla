import { expect, test } from 'bun:test';
import type { ResourceKind } from '@platform/resource-naming-shared/provider-rules';
import { nameViolations } from '@platform/resource-naming-shared/resource-name';
import { envHostnames } from '@product/infra-shared/env-file';
import { ENV_FILES } from '@product/infra-shared/envs';
import { GLOBAL } from '@product/infra-shared/global';
import { envResourceNames } from '@product/infra-shared/naming';

function declaredNames(): [ResourceKind, string][] {
  const names: [ResourceKind, string][] = [
    ['cloudflare-r2-bucket', GLOBAL.state.bucket],
    ['cloudflare-r2-bucket', GLOBAL.shared_data.bucket],
  ];
  for (const env of Object.values(ENV_FILES)) {
    const resources = envResourceNames(env);
    names.push(
      ['cloudflare-worker', resources.worker],
      ['cloudflare-r2-bucket', resources.bucket],
      ['cloudflare-hyperdrive', resources.hyperdrive],
      ['dns-label', resources.s3_token]
    );
    if (env.worker.transfer_rooms_from !== undefined)
      names.push(['cloudflare-worker', env.worker.transfer_rooms_from]);
    for (const host of envHostnames(env))
      for (const label of host.split('.')) names.push(['dns-label', label]);
  }
  return names;
}

test('every derived infrastructure name satisfies its provider’s naming rules', () => {
  const names = declaredNames();
  expect(names.length).toBeGreaterThan(10);
  const broken = names
    .map(([kind, name]) => ({
      kind,
      name,
      problems: nameViolations(kind, name),
    }))
    .filter((entry) => entry.problems.length > 0);
  expect(broken).toEqual([]);
});

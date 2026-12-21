import { expect, test } from 'bun:test';
import { DEFAULT_CANARY_POLICY } from '@libs/infra-server-ts/canary';
import { promote } from '@libs/infra-server-ts/promote';
import {
  type CloudflareCall,
  healthy,
  rollback,
} from '@libs/infra-server-ts/rollback';
import {
  deployed,
  NEW_VERSION,
  OLD_VERSION,
  REQUEST,
  world,
} from './promotion-world.ts';

for (const fault of ['lag', 'persistent', 'foreign'] as const) {
  test(`an acknowledged rollback checks ${fault} traffic without repeating the write`, async () => {
    const before = [deployed(OLD_VERSION), deployed(NEW_VERSION)];
    let writes = 0;
    let reads = 0;
    const call: CloudflareCall = async (method) => {
      if (method === 'POST') {
        writes++;
        return {};
      }
      if (!writes) return { deployments: before };
      reads++;
      if (fault === 'foreign')
        return {
          deployments: [
            ...before,
            deployed(OLD_VERSION, 'rollback by another operator'),
          ],
        };
      if (fault === 'persistent' || reads === 1) return { deployments: before };
      return {
        deployments: [
          ...before,
          deployed(
            OLD_VERSION,
            `rollback from ${NEW_VERSION} to ${OLD_VERSION}`
          ),
        ],
      };
    };
    const result = rollback({
      call,
      accountId: 'acct',
      workerName: 'app',
      versionId: OLD_VERSION,
    });
    if (fault === 'lag')
      await expect(result).resolves.toEqual({
        from: NEW_VERSION,
        to: OLD_VERSION,
      });
    else await expect(result).rejects.toThrow('could not be confirmed');
    expect(writes).toBe(1);
    expect(reads).toBe(fault === 'foreign' ? 1 : 2);
  });
}

test('a mismatched manifest reports the observed digest without response content', async () => {
  const lines: string[] = [];
  const result = await healthy(
    'https://app.test/artifact-provenance.json?sha256=' + 'a'.repeat(64),
    5000,
    {},
    {
      send: async () => new Response('private-response'),
      report: (line) => lines.push(line),
    }
  );
  expect(result).toBe(false);
  expect(lines[0]).toMatch(/observed sha256:[0-9a-f]{64}/);
  expect(lines.join('')).not.toContain('private-response');
});

test('a single stale manifest among four canary samples still rolls back', async () => {
  const w = world({ relation: 'ahead' });
  const delays: number[] = [];
  let manifests = 0;
  const ports = {
    ...w.ports,
    sleep: async (ms: number) => {
      delays.push(ms);
    },
    probe: async (url: string) => {
      if (url.includes('/artifact-provenance.json')) return ++manifests > 1;
      return true;
    },
  };
  await expect(
    promote(ports, { ...REQUEST, canary: DEFAULT_CANARY_POLICY })
  ).rejects.toThrow('failed canary');
  expect(delays).toContain(6000);
  expect(manifests).toBe(4);
  expect(w.posts.map((post) => post.versions)).toEqual([
    [
      { version_id: OLD_VERSION, percentage: 90 },
      { version_id: NEW_VERSION, percentage: 10 },
    ],
    [{ version_id: OLD_VERSION, percentage: 100 }],
  ]);
});

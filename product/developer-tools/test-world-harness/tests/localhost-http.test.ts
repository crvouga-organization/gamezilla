// @io-wall-ok network
import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  ACTOR_HEADER,
  listenHarnessHttpServer,
} from '@product/test-world-harness/localhost-http';
import { openHarness } from '@product/test-world-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

const SYSTEM = defineProductSystem(composeHarnessSlices('localhost-http', []));

async function withListener(
  run: (ctx: {
    readonly apiUrl: string;
    readonly harness: ProductHarness['harness'];
    readonly serverIds: readonly string[];
  }) => Promise<void>
): Promise<void> {
  await using open = await openHarness(SYSTEM);
  const harness = await open.read((s: ProductHarness) => s.harness);
  const previousPort = process.env['HARNESS_HTTP_PORT'];
  const previousApiUrl = process.env['VITE_API_URL'];
  let listener: Awaited<ReturnType<typeof listenHarnessHttpServer>> | undefined;
  try {
    process.env['HARNESS_HTTP_PORT'] = '0';
    listener = await listenHarnessHttpServer(harness);
    const serverIds = harness.serverIds();
    if (serverIds.length === 0) {
      throw new Error('expected at least one harness server');
    }
    await run({ apiUrl: listener.apiUrl, harness, serverIds });
  } finally {
    await listener?.stop();
    if (previousPort === undefined) delete process.env['HARNESS_HTTP_PORT'];
    else process.env['HARNESS_HTTP_PORT'] = previousPort;
    if (previousApiUrl === undefined) delete process.env['VITE_API_URL'];
    else process.env['VITE_API_URL'] = previousApiUrl;
  }
}

test(
  'network faults answer with a generic 503 response without exposing error details',
  async () => {
    await withListener(async ({ apiUrl, harness, serverIds }) => {
      for (const serverId of serverIds) {
        harness.partition('alice', serverId);
      }
      const partitioned = await fetch(`${apiUrl}/api/health`, {
        headers: { [ACTOR_HEADER]: 'alice' },
      });
      const partitionedBody = await partitioned.text();
      expect(partitioned.status).toBe(503);
      expect(partitioned.headers.get('content-type')).toBe(
        'text/plain; charset=utf-8'
      );
      expect(partitionedBody).toBe('Service unavailable');
      expect(partitionedBody).not.toContain('harness partition');
      expect(partitionedBody).not.toContain('alice');
      for (const serverId of serverIds) {
        expect(partitionedBody).not.toContain(serverId);
      }

      harness.heal('alice');
      for (const serverId of serverIds) {
        harness.crash(serverId);
      }
      const crashed = await fetch(`${apiUrl}/api/health`, {
        headers: { [ACTOR_HEADER]: 'alice' },
      });
      const crashedBody = await crashed.text();
      expect(crashed.status).toBe(503);
      expect(crashed.headers.get('content-type')).toBe(
        'text/plain; charset=utf-8'
      );
      expect(crashedBody).toBe('Service unavailable');
      expect(crashedBody).not.toContain('harness crash');
      for (const serverId of serverIds) {
        expect(crashedBody).not.toContain(serverId);
      }

      for (const serverId of serverIds) {
        harness.restart(serverId);
      }
      const healthy = await fetch(`${apiUrl}/api/health`, {
        headers: { [ACTOR_HEADER]: 'alice' },
      });
      await healthy.body?.cancel();
      expect(healthy.status).not.toBe(503);
    });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

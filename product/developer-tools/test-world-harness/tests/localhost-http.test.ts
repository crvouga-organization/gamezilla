// @io-wall-ok network
import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import type { Harness } from '@product/test-world-harness/create-harness';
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

function restoreEnv(key: string, previous: string | undefined): void {
  if (previous === undefined) {
    delete process.env[key];
    return;
  }
  process.env[key] = previous;
}

async function withHarnessListener(
  harness: Harness,
  run: (apiUrl: string) => Promise<void>
): Promise<void> {
  const previousPort = process.env['HARNESS_HTTP_PORT'];
  const previousApiUrl = process.env['VITE_API_URL'];
  process.env['HARNESS_HTTP_PORT'] = '0';
  const listener = await listenHarnessHttpServer(harness);
  try {
    expect(process.env['VITE_API_URL']).toBe(listener.apiUrl);
    await run(listener.apiUrl);
  } finally {
    try {
      await listener.stop();
      expect(process.env['VITE_API_URL']).toBe(previousApiUrl);
    } finally {
      restoreEnv('HARNESS_HTTP_PORT', previousPort);
      restoreEnv('VITE_API_URL', previousApiUrl);
    }
  }
}

async function expectGenericUnavailable(response: Response): Promise<string> {
  expect(response.status).toBe(503);
  expect(response.headers.get('content-type')).toBe(
    'text/plain; charset=utf-8'
  );
  const body = await response.text();
  expect(body).toBe('Service unavailable');
  return body;
}

function withLoadBalancerFault(harness: Harness, fault: unknown): Harness {
  return {
    ...harness,
    loadBalancer: {
      ...harness.loadBalancer,
      fetchFrom: () => async () => {
        throw fault;
      },
    },
  };
}

test(
  'localhost harness HTTP server returns a generic 503 body for partition and crash faults',
  async () => {
    await using open = await openHarness(SYSTEM);
    await open.read(async (s: ProductHarness) => {
      await withHarnessListener(s.harness, async (apiUrl) => {
        const serverIds = s.harness.serverIds();
        expect(serverIds.length).toBeGreaterThan(0);
        for (const serverId of serverIds) {
          s.harness.partition('alice', serverId);
        }
        const partitioned = await fetch(`${apiUrl}/api/health`, {
          headers: { [ACTOR_HEADER]: 'alice' },
        });
        const partitionedBody = await expectGenericUnavailable(partitioned);
        expect(partitionedBody).not.toContain('harness partition');
        expect(partitionedBody).not.toContain('alice');
        for (const serverId of serverIds) {
          expect(partitionedBody).not.toContain(serverId);
        }

        s.harness.heal('alice');
        for (const serverId of serverIds) {
          s.harness.crash(serverId);
        }
        const crashed = await fetch(`${apiUrl}/api/health`, {
          headers: { [ACTOR_HEADER]: 'alice' },
        });
        const crashedBody = await expectGenericUnavailable(crashed);
        expect(crashedBody).not.toContain('harness crash');
        for (const serverId of serverIds) {
          expect(crashedBody).not.toContain(serverId);
        }
      });
    });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test.each([
  'harness partition: sensitive-secret-actor -> /srv/internal/db.ts',
  'harness crash: sensitive-server-node (/srv/internal/router.ts)',
] as const)(
  'localhost harness HTTP server does not expose fault message or stack trace (%s)',
  async (message) => {
    await using open = await openHarness(SYSTEM);
    await open.read(async (s: ProductHarness) => {
      const fault = new TypeError(message);
      fault.stack = `TypeError: ${message}\n    at internalRouter (/srv/internal/db.ts:42:7)`;
      const faultyHarness = withLoadBalancerFault(s.harness, fault);
      await withHarnessListener(faultyHarness, async (apiUrl) => {
        const response = await fetch(`${apiUrl}/api/health`);
        const body = await expectGenericUnavailable(response);
        expect(body).not.toContain('sensitive');
        expect(body).not.toContain('/srv/internal/');
        expect(body).not.toContain('internalRouter');
      });
    });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

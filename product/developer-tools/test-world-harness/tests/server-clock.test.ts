import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

const SYSTEM = defineProductSystem(composeHarnessSlices('server-clock', []));
const DISPLAY_FRAME_MS = 1000 / 60;

test(
  'between two display frames nobody reads a fraction of a millisecond, like in production',
  async () => {
    // regression: test-servers-read-fractions-of-a-millisecond
    await using harness = await openHarness(SYSTEM);
    await harness.advanceTime(DISPLAY_FRAME_MS);
    const read = await harness.read(async (s: ProductHarness) => {
      const app = await s.harness.client('alice');
      return {
        exact: s.session.scheduler.clock.now(),
        server: s.harness.server.clock.now(),
        app: app.clock.now(),
      };
    });
    expect(Number.isInteger(read.exact)).toBe(false);
    expect(read.server).toBe(Math.floor(read.exact));
    expect(read.app).toBe(Math.floor(read.exact));
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

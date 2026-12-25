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
  'between two display frames the server still reads whole milliseconds, like a real server',
  async () => {
    await using harness = await openHarness(SYSTEM);
    await harness.advanceTime(DISPLAY_FRAME_MS);
    const read = await harness.read((s: ProductHarness) => ({
      world: s.session.ports.clock.now(),
      server: s.harness.server.clock.now(),
    }));
    expect(Number.isInteger(read.world)).toBe(false);
    expect(read.server).toBe(Math.floor(read.world));
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

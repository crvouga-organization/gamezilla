import '@product/app-harness/preload';

import { expect, test } from 'bun:test';
import { defineProductSystem } from '@product/app-harness/define-product-system';
import type { ProductHarness } from '@product/app-harness/harness';
import { openHarness } from '@product/app-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/app-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/app-harness/slices';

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

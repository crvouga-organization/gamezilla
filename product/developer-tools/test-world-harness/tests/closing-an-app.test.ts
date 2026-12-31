import '@product/test-world-harness/preload';

import { expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { LayoutStabilityError } from '@platform/layout-stability-shared/layout-stability';
import { ensureActor } from '@product/test-world-harness/actor-ui';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

const SYSTEM = defineProductSystem(composeHarnessSlices('closing', []));

test(
  'a shell without billing opens without querying absent tables',
  async () => {
    const warnings = spyOn(console, 'warn');
    try {
      await using harness = await openHarness(SYSTEM);
      await harness.read(async (s: ProductHarness) => {
        await ensureActor(s, 'alice');
        await s.session.waitForIdle();
      });
      expect(
        warnings.mock.calls.filter(([message]) =>
          String(message).includes('SQL watch refresh failed')
        )
      ).toEqual([]);
    } finally {
      warnings.mockRestore();
    }
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

async function openAppThatComplainsWhenItCloses(
  s: ProductHarness
): Promise<void> {
  await ensureActor(s, 'alice');
  const { ui } = present(s.actors.get('alice'), "alice's app");
  const close = ui.close.bind(ui);
  Object.assign(ui, {
    close: async () => {
      await close();
      throw new LayoutStabilityError(['a page shifted']);
    },
  });
}

test.each(['restartActor', 'resetActor'] as const)(
  'after %s an app is gone, also when it complains while it closes',
  async (closing) => {
    await using harness = await openHarness(SYSTEM);
    const appsLeft = await harness.read(async (s: ProductHarness) => {
      await openAppThatComplainsWhenItCloses(s);
      expect(s.runtime[closing]('alice')).rejects.toThrow('a page shifted');
      await s.session.waitForIdle();
      return [...s.actors.keys()];
    });
    expect(appsLeft).toEqual([]);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

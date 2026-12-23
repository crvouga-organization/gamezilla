import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { ensureActor } from '@libs/harness-ts/actor-ui';
import { defineProductSystem } from '@libs/harness-ts/define-product-system';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { openHarness } from '@libs/harness-ts/open-harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@libs/harness-ts/product-harness-timeout';
import { composeHarnessSlices } from '@libs/harness-ts/slices';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { LayoutStabilityError } from '@pkgs/layout-stability-shared-ts/layout-stability';

const SYSTEM = defineProductSystem(composeHarnessSlices('closing', []));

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

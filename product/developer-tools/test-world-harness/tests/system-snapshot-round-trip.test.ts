import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { defineSub } from '@product/app-module-shared/manifest';
import { Handles } from '@product/test-ids-shared/handles';
import { signInWithGoogleAsAccount } from '@product/test-world-harness/auth-actions';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { shownText, visible } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { captureSnapshot } from '@product/test-world-harness/probes';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { openAccount } from '@product/test-world-harness/shell-actions';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { restoreSystemSnapshot } from '@product/test-world-harness/system-snapshot';

const PROFILE = defineSub({
  name: 'profile',
  tables: [
    defineTable({
      domain: 'profile',
      name: 'profile',
      columns: {
        username: 'text',
        avatar_config: 'json',
        username_changed_at: 'timestamp',
        username_norm: 'text',
      },
    }),
  ],
  topicMap: {},
  queries: [],
  mutations: () => Promise.resolve([]),
});

const SYSTEM = defineProductSystem(
  composeHarnessSlices('snapshots', [{ name: 'profile', sub: PROFILE }])
);

const CHECKED_WITHIN_MS = 10_000;

function signInMethodsOf(s: ProductHarness): Promise<string | null> {
  return shownText(s, 'alice', [Handles.accountSignInMethods]);
}

async function whatPeopleSee(s: OpenHarness) {
  await s.apply(openAccount, 'alice');
  await s.apply(openAccount, 'bob');
  await s.until(signInMethodsOf, {
    maxMs: CHECKED_WITHIN_MS,
    pred: (shown) => shown?.includes('Checking') === false,
  });
  return {
    account: await s.read(signedInAccountOf, 'alice'),
    signInMethods: await s.read(signInMethodsOf),
    aliceMaySignOut: await s.read(visible, 'alice', [Handles.accountSignOut]),
    offersExport: await s.read(visible, 'alice', ['account-privacy']),
    offersDeletion: await s.read(visible, 'alice', ['account-delete']),
    bobMaySignIn: await s.read(visible, 'bob', [Handles.accountSignIn]),
  };
}

test(
  'people see after a restore what they saw when the snapshot was captured',
  async () => {
    await using original = await openHarness(SYSTEM);
    await original.apply(signInWithGoogleAsAccount, 'alice', 'alice');
    const seen = await whatPeopleSee(original);
    expect(seen).toEqual({
      account: expect.any(String),
      signInMethods: expect.stringContaining('@'),
      aliceMaySignOut: true,
      offersExport: false,
      offersDeletion: false,
      bobMaySignIn: true,
    });
    await original.apply(captureSnapshot, ['alice', 'bob']);
    const snapshot = present(
      await original.read((s: ProductHarness) => s.probes.snapshot),
      'the captured snapshot'
    );

    await using restored = await openHarness(SYSTEM);
    await restored.read(({ harness }: ProductHarness) =>
      restoreSystemSnapshot(
        {
          harness,
          clientIds: snapshot.clientIds,
          liveClients: new Map(),
          clientSqlByAddress: new Map(),
        },
        snapshot
      )
    );
    expect(await whatPeopleSee(restored)).toEqual(seen);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

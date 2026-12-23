import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import { signInWithGoogleAsAccount } from '@libs/harness-ts/auth-actions';
import { defineProductSystem } from '@libs/harness-ts/define-product-system';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { signedInAccountOf } from '@libs/harness-ts/identity';
import { shownText, visible } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { openHarness } from '@libs/harness-ts/open-harness';
import { captureSnapshot } from '@libs/harness-ts/probes';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@libs/harness-ts/product-harness-timeout';
import { openAccount } from '@libs/harness-ts/shell-actions';
import { composeHarnessSlices } from '@libs/harness-ts/slices';
import { restoreSystemSnapshot } from '@libs/harness-ts/system-snapshot';
import { defineSub } from '@libs/sub-shared-ts/manifest';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';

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

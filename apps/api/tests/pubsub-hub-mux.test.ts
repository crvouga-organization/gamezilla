import { expect, test } from 'bun:test';
import { sanitizeMuxUpgradeRequest } from '@apps/api/pubsub-hub';
import {
  encodeHubMuxIdentity,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
  type HubMuxIdentity,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import {
  bucketPercentage,
  type FeatureFlagDefinition,
  isFeatureFlagEnabled,
} from '@product/app-config-shared/feature-flags';

const ALICE: HubMuxIdentity = {
  actorId: 'acct-alice',
  deviceId: '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10',
  accountId: 'acct-alice',
};

test('sanitizeMuxUpgradeRequest strips headers by default and honors per-subject kill switch', () => {
  const upgrade = () =>
    new Request('https://api.example.test/api/pubsub', {
      headers: {
        upgrade: 'websocket',
        [HUB_MUX_HEADER]: '1',
        [HUB_MUX_IDENTITY_HEADER]: encodeHubMuxIdentity(ALICE),
      },
    });
  const defaultOff = sanitizeMuxUpgradeRequest(upgrade(), {});
  expect(defaultOff.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(defaultOff.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();

  const killed = sanitizeMuxUpgradeRequest(upgrade(), {
    FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: false }),
  });
  expect(killed.headers.get(HUB_MUX_HEADER)).toBeNull();
  expect(killed.headers.get(HUB_MUX_IDENTITY_HEADER)).toBeNull();

  const enabled = sanitizeMuxUpgradeRequest(upgrade(), {
    FEATURE_FLAG_OVERRIDES: JSON.stringify({ mux_session_ws: true }),
  });
  expect(enabled.headers.get(HUB_MUX_HEADER)).toBe('1');
  expect(enabled.headers.get(HUB_MUX_IDENTITY_HEADER)).toBe(
    encodeHubMuxIdentity(ALICE)
  );

  const registry: Readonly<Record<string, FeatureFlagDefinition>> = {
    mux_session_ws: {
      key: 'mux_session_ws',
      defaultEnabled: false,
      description: 'canary',
      owner: 'platform',
      rolloutPercentage: 50,
      killed: false,
    },
  };
  let foundOn = false;
  let foundOff = false;
  for (let i = 0; i < 40; i += 1) {
    const id = `user-${String(i)}`;
    const on = isFeatureFlagEnabled(
      'mux_session_ws',
      { subjectId: id },
      registry
    );
    expect(on).toBe(bucketPercentage('mux_session_ws', id) < 50);
    if (on) foundOn = true;
    else foundOff = true;
  }
  expect(foundOn && foundOff).toBe(true);
});

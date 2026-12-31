import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { booleanKvCodec } from '@platform/kv-shared/kv-state-codec';
import { readPersistedSoundsOn } from '@platform/sounds-client/contexts';

// regression: sounds-preference-observed-on-wrong-device
test('sound reads belong to the supplied device store', async () => {
  const codec = booleanKvCodec(asKeyword('ui.prefs/value'));
  const mutedDevice = {
    get: async () => codec.encode(true),
  };
  const freshDevice = { get: async () => null };
  expect(await readPersistedSoundsOn(mutedDevice)).toBe(false);
  expect(await readPersistedSoundsOn(freshDevice)).toBe(true);
  expect(await readPersistedSoundsOn(mutedDevice)).toBe(false);
});

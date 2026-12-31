import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { takeSharedAddress } from '@apps/stack/share-live-space';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import {
  openSoloSpaceList,
  SOLO_SPACES_KEY,
} from '@product/solo-spaces-client/solo-space-list';

const API = 'https://web.example';

async function keptOnDevice(spaceId: string): Promise<string> {
  const kv = new KvImplInMemory();
  await openSoloSpaceList({
    kv,
    isMine: () => true,
    hear: () => undefined,
  }).save(spaceId, () => ({ accountId: 'me', title: null }));
  return JSON.stringify(await kv.get(SOLO_SPACES_KEY));
}

function pageOf(kept: string | null, ringsUntilShared: number) {
  const rings: string[] = [];
  const context = {
    location: { href: `${API}/space/mine?tab=1` },
    window: { dispatchEvent: () => true },
    Event: class {},
    localStorage: {
      getItem: (key: string) =>
        key === SOLO_SPACES_KEY && rings.length < ringsUntilShared
          ? kept
          : null,
    },
    fetch: async (url: string, init: { method: string }) => {
      rings.push(`${init.method} ${url}`);
    },
  };
  return {
    rings,
    device: {
      apiOrigin: API,
      view: {
        evaluate: <T>(script: string): Promise<T> =>
          Promise.resolve(runInNewContext(script, context)),
      },
    },
  };
}

const RING = `POST ${API}/api/pubsub/doorbell?door=space%3Amine`;
const noWait = () => Promise.resolve();

// regression: live-journey-leaves-the-space-on-its-device
test('a space that only its device knows is visited until everybody can open it', async () => {
  const page = pageOf(await keptOnDevice('mine'), 2);
  expect(await takeSharedAddress(page.device, noWait)).toBe(
    `${API}/space/mine?tab=1`
  );
  expect(page.rings).toEqual([RING, RING]);
});

test('a space the server already knows is not visited', async () => {
  const page = pageOf(null, 1);
  await takeSharedAddress(page.device, noWait);
  expect(page.rings).toEqual([]);
});

test('a space that never leaves its device is reported', async () => {
  const page = pageOf(await keptOnDevice('mine'), Number.POSITIVE_INFINITY);
  await expect(takeSharedAddress(page.device, noWait)).rejects.toThrow(
    'the space stayed on its own device'
  );
});

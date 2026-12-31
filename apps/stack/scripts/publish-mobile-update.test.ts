import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { version } from '@apps/client/package.json';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { publishMobileUpdate } from './publish-mobile-update';

const descriptor = 'mobile-update/' + version + '.json';
const commit = '0123456789abcdef0123456789abcdef01234567';
const bytes = Buffer.from('installed client');
const checksum = createHash('sha256').update(bytes).digest('hex');
const update = { commit, bytes, checksum };

test('mobile publication writes the checksum archive before advertising it to installed apps', async () => {
  const store = new ObjectStoreImplInMemory();
  const writes: string[] = [];
  await publishMobileUpdate(
    {
      get: (key) => store.get(key),
      put: async (key, body, type) => {
        await store.put(key, body, type);
        writes.push(key);
      },
    },
    update
  );
  const archive = 'assets/mobile-' + checksum + '.zip';
  expect(writes).toEqual([archive, descriptor]);
  const stored = await store.get(archive);
  expect(stored?.contentType).toBe('application/zip');
  expect(await new Response(stored?.body).text()).toBe('installed client');
  const pointer = await store.get(descriptor);
  expect(await new Response(pointer?.body).json()).toEqual({
    version: version + '+' + commit,
    url: webOrigin() + '/' + archive,
    checksum,
  });
});

test('a failed archive write leaves the current native version available', async () => {
  const store = new ObjectStoreImplInMemory();
  await publishMobileUpdate(store, update);
  const prior = await store.get(descriptor);
  const attempted: string[] = [];
  await expect(
    publishMobileUpdate(
      {
        get: (key) => store.get(key),
        put: async (key) => {
          attempted.push(key);
          throw new Error('upload failed');
        },
      },
      update
    )
  ).rejects.toThrow('upload failed');
  expect(attempted).toEqual(['assets/mobile-' + checksum + '.zip']);
  expect(
    await new Response((await store.get(descriptor))?.body).text()
  ).toEqual(await new Response(prior?.body).text());
});

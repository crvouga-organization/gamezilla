import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { installedLane, nativeLane } from '@apps/client/native-lane';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { publishMobileUpdate } from './publish-mobile-update';

const version = installedLane();

const descriptor = 'mobile-update/' + version + '.json';
const commit = '0123456789abcdef0123456789abcdef01234567';
const bytes = Buffer.from('installed client');
const checksum = createHash('sha256').update(bytes).digest('hex');
const update = { lane: version, commit, bytes, checksum };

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

test('a retry cannot rebind an advertised native version or overwrite its archive', async () => {
  const store = new ObjectStoreImplInMemory();
  await publishMobileUpdate(store, update);
  const changed = Buffer.from('different build');
  await expect(
    publishMobileUpdate(store, { ...update, bytes: changed })
  ).rejects.toThrow('bundle identity');
  await expect(
    publishMobileUpdate(store, {
      lane: version,
      commit,
      bytes: changed,
      checksum: createHash('sha256').update(changed).digest('hex'),
    })
  ).rejects.toThrow('published mobile version');
  expect(
    await new Response(
      (await store.get('assets/mobile-' + checksum + '.zip'))?.body
    ).text()
  ).toBe('installed client');
  expect(await store.listKeys()).toHaveLength(2);
});

test('an interrupted pointer write can be replayed without disturbing another native lane', async () => {
  const store = new ObjectStoreImplInMemory();
  const legacy = 'mobile-update/0.9.0.json';
  await store.put(legacy, Buffer.from('previous'), 'application/json');
  await expect(
    publishMobileUpdate(
      {
        get: (key) => store.get(key),
        put: async (key, body, type) => {
          if (key === descriptor) throw new Error('interrupted');
          await store.put(key, body, type);
        },
      },
      update
    )
  ).rejects.toThrow('interrupted');
  expect(await store.head(descriptor)).toBe(false);
  await publishMobileUpdate(store, update);
  await publishMobileUpdate(store, update);
  expect(await store.listKeys()).toHaveLength(3);
  expect(await new Response((await store.get(legacy))?.body).text()).toBe(
    'previous'
  );
});

test('a different native implementation selects a distinct update URL without reusing the legacy lane', () => {
  const first = 'MainActivity.java AppDelegate.swift';
  expect(nativeLane(first)).not.toBe(nativeLane(first + ' changed'));
  expect(nativeLane(first)).not.toBe(version);
  expect(() => nativeLane('')).toThrow('Incomplete native');
});

test('a lost update race cannot overwrite a later descriptor', async () => {
  const store = new ObjectStoreImplInMemory();
  await publishMobileUpdate(store, update);
  await expect(
    publishMobileUpdate(
      {
        get: (key) => store.get(key),
        put: async (key, body, type, expected) => {
          if (key === descriptor)
            await store.put(key, Buffer.from('newer'), type);
          await store.put(key, body, type, expected);
        },
      },
      update
    )
  ).rejects.toThrow('changed before publication');
  expect(await new Response((await store.get(descriptor))?.body).text()).toBe(
    'newer'
  );
});

test('bridge configuration, Gradle and native project settings each identify a new runtime', () => {
  const tree = 'MainActivity.java AppDelegate.swift';
  for (const path of [
    'capacitor.config.ts',
    'variables.gradle',
    'App.xcodeproj/project.pbxproj',
  ])
    expect(nativeLane(tree + ' 1 ' + path)).not.toEqual(
      nativeLane(tree + ' 2 ' + path)
    );
});

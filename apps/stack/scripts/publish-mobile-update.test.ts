import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installedLane, nativeLane } from '@apps/client/native-lane';
import { removeTree } from '@platform/fs-server/remove-tree';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { runCapture } from '@product/infra-secrets-server/subprocess';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import {
  previousLanes,
  publishBesideOthers,
  publishMobileUpdate,
  sharedCommitIn,
} from './publish-mobile-update';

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

const later = 'fedcba9876543210fedcba9876543210fedcba98';

function builtAt(at: string, content: string) {
  const built = Buffer.from(content);
  return {
    lane: version,
    commit: at,
    bytes: built,
    checksum: createHash('sha256').update(built).digest('hex'),
  };
}

test('a release that a newer one overtook keeps its archive and leaves the newer version advertised', async () => {
  const store = new ObjectStoreImplInMemory();
  const newer = builtAt(later, 'newer client');
  await publishMobileUpdate(store, newer);
  expect(await publishMobileUpdate(store, update, () => commit)).toBe(
    'overtaken'
  );
  const pointer = await store.get(descriptor);
  expect(await new Response(pointer?.body).json()).toMatchObject({
    version: version + '+' + later,
    checksum: newer.checksum,
  });
  expect(await store.head('assets/mobile-' + checksum + '.zip')).toBe(true);
});

test('a newer release replaces the advertised version and one from another history is refused', async () => {
  const store = new ObjectStoreImplInMemory();
  await publishMobileUpdate(store, update);
  const newer = builtAt(later, 'newer client');
  await expect(
    publishMobileUpdate(store, newer, () => 'a'.repeat(40))
  ).rejects.toThrow('published history');
  expect(await publishMobileUpdate(store, newer, () => commit)).toBe(
    'published'
  );
  const pointer = await store.get(descriptor);
  expect(await new Response(pointer?.body).json()).toMatchObject({
    version: version + '+' + later,
  });
});

test('each platform ignores changes to the other and isolates native and bridge changes', () => {
  const tree =
    '1 apps/client/android/MainActivity.java\n2 apps/client/ios/AppDelegate.swift\n3 apps/client/capacitor.config.ts\n';
  const android = nativeLane(tree, 'android');
  expect(android).not.toBe(nativeLane(tree));
  expect(nativeLane(tree.replace('2 ', '4 '), 'android')).toBe(android);
  expect(nativeLane(tree.replace('1 ', '4 '), 'android')).not.toBe(android);
  expect(nativeLane(tree.replace('3 ', '4 '), 'android')).not.toBe(android);
  const ios = nativeLane(tree, 'ios');
  expect(ios).not.toBe(nativeLane(tree));
  expect(nativeLane(tree.replace('1 ', '4 '), 'ios')).toBe(ios);
  expect(nativeLane(tree.replace('2 ', '4 '), 'ios')).not.toBe(ios);
  expect(nativeLane(tree.replace('3 ', '4 '), 'ios')).not.toBe(ios);
});

test('one archive advances Android and TestFlight before the reconciled feed, even after interruption', async () => {
  const store = new ObjectStoreImplInMemory();
  const ios = installedLane('ios');
  const key = 'mobile-update/' + ios + '.json';
  const failed = async () => ({
    get: (name: string) => store.get(name),
    put: async () => {
      throw new Error('offline');
    },
  });
  await expect(
    publishMobileUpdate(store, update, undefined, failed)
  ).rejects.toThrow('offline');
  expect(await store.head(descriptor)).toBe(false);
  const target = async () => store;
  await publishMobileUpdate(store, update, undefined, target);
  const android = installedLane('android');
  const androidPointer = await store.get('mobile-update/' + android + '.json');
  expect(await new Response(androidPointer?.body).json()).toEqual({
    version: android + '+' + commit,
    url: webOrigin() + '/assets/mobile-' + checksum + '.zip',
    checksum,
  });
  const pointer = await store.get(key);
  expect(await new Response(pointer?.body).json()).toEqual({
    version: ios + '+' + commit,
    url: webOrigin() + '/assets/mobile-' + checksum + '.zip',
    checksum,
  });
  expect(await store.head(descriptor)).toBe(true);
  await publishMobileUpdate(store, builtAt(later, 'new'), () => commit, target);
  await publishMobileUpdate(store, update, () => commit, target);
  expect(await new Response((await store.get(key))?.body).json()).toMatchObject(
    {
      version: ios + '+' + later,
    }
  );
});

test('the catch-up release only updates reviewed compatible installations', () => {
  expect(previousLanes('1.0.0-' + 'f'.repeat(64))).toEqual([]);
});

// regression: native-change-stopped-updates-of-installed-apps
test('a native change cannot quietly stop the updates of apps already installed', () => {
  const earlier = previousLanes(installedLane());
  expect(
    earlier,
    'The native code changed: review previousLanes in publish-mobile-update.ts'
  ).not.toEqual([]);
  expect(new Set(earlier).size).toBe(earlier.length);
  for (const today of [undefined, 'ios', 'android'] as const)
    expect(earlier).not.toContain(installedLane(today));
  for (const before of [
    '480616ea',
    '9f33da3e',
    '377758c1',
    'ebff345a',
    '0a79ccc9',
  ])
    expect(earlier.some((lane) => lane.startsWith('1.0.0-' + before))).toBe(
      true
    );
});

test('launcher paint cannot strand installed clients, while Android runtime edits still isolate them', () => {
  const tree = 'MainActivity.java AppDelegate.swift\n';
  const resources = 'apps/client/android/app/src/main/res/';
  for (const platform of [undefined, 'android', 'ios'] as const) {
    for (const folder of ['values', 'values-night']) {
      const path = resources + folder + '/colors.xml';
      expect(nativeLane(tree + 'a\t' + path, platform)).toBe(
        nativeLane(tree + 'b\t' + path, platform)
      );
    }
  }
  expect(
    nativeLane(tree + 'a\t' + resources + 'values/strings.xml', 'android')
  ).not.toBe(nativeLane(tree, 'android'));
});

test('two releases publishing together leave the newer one advertised', async () => {
  const store = new ObjectStoreImplInMemory();
  const newer = { ...update, commit: 'f'.repeat(40) };
  const older = { ...update, commit: 'e'.repeat(40) };
  await publishMobileUpdate(store, update);
  let raced = false;
  const shared = (first: string, second: string) =>
    first === commit || second === commit ? commit : older.commit;
  const outcome = await publishBesideOthers(() =>
    publishMobileUpdate(
      {
        get: (key) => store.get(key),
        put: async (key, body, type, expected) => {
          if (key === descriptor && !raced) {
            raced = true;
            await publishMobileUpdate(store, newer, shared);
          }
          await store.put(key, body, type, expected);
        },
      },
      older,
      shared
    )
  );
  expect(outcome).toBe('overtaken');
  expect(
    await new Response((await store.get(descriptor))?.body).json()
  ).toMatchObject({ version: version + '+' + newer.commit });
});

test('only a lost race is published again', async () => {
  let attempts = 0;
  await expect(
    publishBesideOthers(async () => {
      attempts += 1;
      throw new Error('denied');
    })
  ).rejects.toThrow('denied');
  expect(attempts).toBe(1);
});

// regression: mobile-ota-history-fetch-crashes-git
test('the shared commit is read from a history kept apart from the shallow checkout', () => {
  const root = mkdtempSync(join(tmpdir(), 'mobile-history-'));
  try {
    const source = join(root, 'source');
    runCapture('git', ['init', '--quiet', source]);
    const commitNow = (message: string) => {
      const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
      const options = ['--quiet', '--allow-empty', '--no-verify', '-m'];
      runCapture('git', [
        ...['-C', source, ...identity, '-c', 'commit.gpgsign=false'],
        ...['commit', ...options, message],
      ]);
      return runCapture('git', ['-C', source, 'rev-parse', 'HEAD']);
    };
    const earlier = commitNow('earlier');
    const later = commitNow('later');
    const history = join(root, 'history.git');
    runCapture('git', ['clone', '--quiet', '--bare', source, history]);
    expect(sharedCommitIn(history)(earlier, later)).toBe(earlier);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

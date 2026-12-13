import { expect, test } from 'bun:test';
import {
  type AppleClient,
  configureIdentifier,
  findApp,
} from './mobile-release-asc-check';

const bundle = 'app.example.mobile';
const prefix = 'AB12345678';
const identifier = {
  id: 'abc',
  attributes: { identifier: bundle, seedId: prefix },
};
const yes = async () => true;

function fixture(ids: (typeof identifier)[], enabled: string[]) {
  const writes: object[] = [];
  const apple: AppleClient = {
    async list(path) {
      if (path === 'bundleIds?filter[identifier]=' + bundle) return ids;
      if (path === 'bundleIds/abc/bundleIdCapabilities?limit=200')
        return enabled.map((capabilityType) => ({
          id: capabilityType,
          attributes: { capabilityType },
        }));
      throw new Error('Unexpected path ' + path);
    },
    async create(type, attributes, relationships) {
      writes.push({ type, attributes, relationships });
      return identifier;
    },
  };
  return { apple, writes };
}

test('Apple setup registers the confirmed bundle and enables only missing capabilities', async () => {
  const { apple, writes } = fixture([], ['IN_APP_PURCHASE']);
  expect(await configureIdentifier(apple, bundle, 'Example', yes)).toBe(prefix);
  expect(writes).toEqual([
    {
      type: 'bundleIds',
      attributes: { identifier: bundle, name: 'Example', platform: 'IOS' },
      relationships: undefined,
    },
    {
      type: 'bundleIdCapabilities',
      attributes: { capabilityType: 'ASSOCIATED_DOMAINS' },
      relationships: { bundleId: { data: { type: 'bundleIds', id: 'abc' } } },
    },
  ]);
});

test('rerunning setup reuses the identifier without changing Apple settings', async () => {
  const { apple, writes } = fixture(
    [identifier],
    ['IN_APP_PURCHASE', 'ASSOCIATED_DOMAINS']
  );
  expect(
    await configureIdentifier(apple, bundle, 'Example', async () => false)
  ).toBe(prefix);
  expect(writes).toEqual([]);
});

test('declining registration leaves Apple untouched', async () => {
  const { apple, writes } = fixture([], []);
  await expect(
    configureIdentifier(apple, bundle, 'Example', async () => false)
  ).rejects.toThrow('Register the identifier');
  expect(writes).toEqual([]);
});

test('app lookup distinguishes a missing record from a mismatched app', async () => {
  const { apple } = fixture([], []);
  expect(
    await findApp({ ...apple, list: async () => [] }, bundle)
  ).toBeUndefined();
  await expect(
    findApp(
      {
        ...apple,
        list: async () => [{ id: '1', attributes: { bundleId: 'other' } }],
      },
      bundle
    )
  ).rejects.toThrow('Unexpected Apple app');
  const app = { id: '1', attributes: { bundleId: bundle } };
  expect(await findApp({ ...apple, list: async () => [app] }, bundle)).toEqual(
    app
  );
});

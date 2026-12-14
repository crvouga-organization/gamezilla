import { expect, test } from 'bun:test';
import {
  type AppleClient,
  configureIdentifier,
  confirmAppleTeam,
  findApp,
} from './mobile-release-asc-check';
import { inviteInternalTester } from './mobile-release-testflight';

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
    async addTester(groupId, testerId) {
      writes.push({ groupId, testerId });
    },
    async list(path) {
      if (path === 'bundleIds?filter[identifier]=' + bundle) return ids;
      if (path === 'bundleIds/abc/bundleIdCapabilities')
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

test('a retry after registration adds only the remaining capability', async () => {
  const { apple, writes } = fixture([identifier], ['IN_APP_PURCHASE']);
  expect(await configureIdentifier(apple, bundle, 'Example', yes)).toBe(prefix);
  expect(writes).toEqual([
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

test('a new team without certificates needs explicit confirmation before writes', async () => {
  const { apple, writes } = fixture([], []);
  const fresh = { ...apple, list: async () => [] };
  await expect(
    confirmAppleTeam(fresh, prefix, async (question) => {
      expect(question).toContain(
        'Cannot independently verify Team ID ' + prefix
      );
      expect(question).toContain('No apps visible');
      return false;
    })
  ).rejects.toThrow('Stopped before making Apple changes');
  await confirmAppleTeam(fresh, prefix, yes);
  expect(writes).toEqual([]);
});

test('the team prompt shows existing apps before registration', async () => {
  const { apple, writes } = fixture([], []);
  const other = {
    ...apple,
    list: async (path: string) =>
      path.startsWith('certificates?')
        ? []
        : [{ id: '1', attributes: { bundleId: 'example.work' } }],
  };
  await expect(
    confirmAppleTeam(other, prefix, async (question) => {
      expect(question).toContain('example.work');
      return false;
    })
  ).rejects.toThrow('Stopped before making Apple changes');
  expect(writes).toEqual([]);
});

test('an unreadable team certificate stops setup before confirmation', async () => {
  const { apple, writes } = fixture([], []);
  await expect(
    confirmAppleTeam({ ...apple, list: async () => [identifier] }, prefix, yes)
  ).rejects.toThrow('certificate content');
  expect(writes).toEqual([]);
});

const group = {
  id: 'internal',
  attributes: { name: 'Internal', isInternalGroup: true },
};
const email = 'me+ios@example.app';

function testerFixture(existing: boolean, member: boolean) {
  const { apple, writes } = fixture([], []);
  const tester = { id: 'tester', attributes: { email } };
  const client: AppleClient = {
    ...apple,
    async list(path) {
      if (path === 'users?filter[username]=me%2Bios%40example.app')
        return [{ id: 'user', attributes: { username: email } }];
      if (path === 'betaTesters?filter[email]=me%2Bios%40example.app')
        return existing ? [tester] : [];
      if (path === 'betaGroups/internal/betaTesters?limit=200')
        return member ? [tester] : [];
      throw new Error('Unexpected path ' + path);
    },
  };
  return { client, writes };
}

test('internal tester creation needs an existing team user and explicit consent', async () => {
  const { client, writes } = testerFixture(false, false);
  await expect(
    inviteInternalTester({ ...client, list: async () => [] }, group, email, yes)
  ).rejects.toThrow('existing App Store Connect user');
  await expect(
    inviteInternalTester(
      client,
      { ...group, attributes: { isInternalGroup: false } },
      email,
      yes
    )
  ).rejects.toThrow('internal group');
  await inviteInternalTester(client, group, email, async () => false);
  expect(writes).toEqual([]);
  await inviteInternalTester(client, group, email, yes);
  expect(writes).toEqual([
    {
      type: 'betaTesters',
      attributes: { email },
      relationships: {
        betaGroups: { data: [{ type: 'betaGroups', id: 'internal' }] },
      },
    },
  ]);
});

test('existing testers are linked once and group members are never reinvited', async () => {
  const { client, writes } = testerFixture(true, false);
  await inviteInternalTester(client, group, email, yes);
  expect(writes).toEqual([{ groupId: 'internal', testerId: 'tester' }]);
  const member = testerFixture(true, true);
  await inviteInternalTester(member.client, group, email, yes);
  expect(member.writes).toEqual([]);
});

import { describe, expect, test } from 'bun:test';
import {
  accountsOfIdentities,
  type DirectoryDb,
  peopleByEmail,
  peopleByName,
} from '@pkgs/observability-cli-shared-ts/person-directory';

const PROVIDER_USERS = [
  { id: 'idp-ada', name: 'Ada Lovelace', email: 'ada@example.test' },
  { id: 'idp-never-opened-the-app', name: 'Grace Hopper', email: null },
];
const LINKS = [{ user_id: 'account-ada', external_id: 'idp-ada' }];

function database(): DirectoryDb {
  return {
    query(statement) {
      return new Promise((resolve) => {
        const text = statement.sql;
        const values = statement.values;
        if (text.includes('FROM auth_external_accounts')) {
          resolve(
            LINKS.filter((link) => values.includes(link.external_id)).map(
              (link) => ({ id: link.user_id })
            )
          );
          return;
        }
        if (text.includes('FROM idp_users') && text.includes('email')) {
          resolve(
            PROVIDER_USERS.filter((user) => values.includes(user.email)).map(
              (user) => ({ id: user.id })
            )
          );
          return;
        }
        if (text.includes('FROM idp_users')) {
          resolve(
            PROVIDER_USERS.map((user) => ({ id: user.id, name: user.name }))
          );
          return;
        }
        resolve([]);
      });
    },
  };
}

describe('finding a person from the identity provider', () => {
  // regression: obs-person-name-resolves-to-provider-id
  test('a name leads to the app account the spans carry, never the provider id', async () => {
    const ids = await peopleByName(database())('ada lovelace');
    expect(ids).toEqual(['account-ada']);
  });

  // regression: obs-person-name-resolves-to-provider-id
  test('an email leads to the app account too', async () => {
    expect(await peopleByEmail(database())('ada@example.test')).toBe(
      'account-ada'
    );
  });

  test('a provider user who never opened the app is not a person the traces know', async () => {
    expect(
      await accountsOfIdentities(database(), ['idp-never-opened-the-app'])
    ).toEqual([]);
    expect(await accountsOfIdentities(database(), [])).toEqual([]);
  });
});

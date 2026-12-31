import { expect, test } from 'bun:test';
import { setPendingSignupUsername } from '@product/auth-shared/pending-signup-username';
import { markWritten } from '@product/moderation-shared/user-written';
import { ProfileEnsurer } from '@product/profile-client/ensure-profile';

function deviceWith(username: string | null | undefined) {
  const rows =
    username === undefined
      ? []
      : [
          {
            username:
              username === null ? null : markWritten('username', username),
          },
        ];
  const sent: unknown[] = [];
  const client: ConstructorParameters<typeof ProfileEnsurer>[0] = {
    query: async () => rows,
    mutate: async (_mutation, args) => {
      sent.push(args);
      return { ok: true, mutationId: 'm-1' };
    },
  };
  return { client, sent };
}

test.each([
  ['nobody on this device', undefined, 1],
  ['someone without a username', null, 1],
  ['someone with an empty username', '', 1],
  ['someone with a username', 'alice', 0],
])('opening the app as %s', async (_who, username, saves) => {
  const { client, sent } = deviceWith(username);
  await new ProfileEnsurer(client, {}).ensure('me', null);
  expect(sent).toHaveLength(saves);
});

test('a username chosen while signing up is saved over the one on the device', async () => {
  const { client, sent } = deviceWith('alice');
  const authClient = {};
  setPendingSignupUsername(authClient, 'chosen');
  const ensurer = new ProfileEnsurer(client, authClient);
  await ensurer.ensure('me', 'external');
  await ensurer.ensure('me', 'external');
  expect(sent).toEqual([{ username: 'chosen' }]);
});

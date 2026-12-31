import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { IdProvider } from '@platform/uuid-client/solid';
import { useFriendActionMutations } from '@product/friends-client/use-friend-action-mutations';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import {
  FRIENDS_ALREADY_FRIENDS,
  FRIENDS_BLOCKED,
  FRIENDS_COOLDOWN,
  FRIENDS_REQUEST_EXISTS,
  FRIENDS_REQUESTS_DISABLED,
} from '@product/friends-shared/friends-mutation-codes';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

const UNREAD = 'words only the server understands';

function refusing(code: string): MutationClient {
  return {
    query: async () => [],
    mutate: async () => ({
      ok: false,
      failures: [{ rule: code, code, message: UNREAD }],
    }),
    drain: async () => undefined,
  };
}

async function asking(code: string): Promise<unknown> {
  const made: FriendActionMutations[] = [];
  function Asker() {
    made.push(
      useFriendActionMutations({
        userId: () => 'bob',
        incomingRequestId: () => null,
        outgoingRequestId: () => null,
      })
    );
    return null;
  }
  renderWithI18n(() => (
    <IdProvider createId={() => 'request-1'} random={() => 0.5}>
      <MutationClientContext value={refusing(code)}>
        <Asker />
      </MutationClientContext>
    </IdProvider>
  ));
  const [answer] = await Promise.allSettled(made.map((of) => of.addFriend()));
  return answer?.status === 'rejected' ? answer.reason : null;
}

// regression: a-refused-friend-request-said-try-again
test.each([
  [
    FRIENDS_BLOCKED,
    'Your friend request could not be shared because the person is unavailable.',
  ],
  [FRIENDS_COOLDOWN, 'Please wait before sending another friend request.'],
  [FRIENDS_REQUEST_EXISTS, 'This person already sent you a friend request.'],
  [FRIENDS_ALREADY_FRIENDS, 'You are already friends with this person.'],
  [
    FRIENDS_REQUESTS_DISABLED,
    "You can't send this person a friend request right now.",
  ],
  ['UNKNOWN', 'Your friend request could not be shared. Try again.'],
])('a request refused with %s tells its reason', async (code, reason) => {
  expect(await asking(code)).toMatchObject({
    name: explained('').name,
    message: reason,
  });
});

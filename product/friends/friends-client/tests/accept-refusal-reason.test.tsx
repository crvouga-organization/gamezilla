import { afterEach, expect, test } from 'bun:test';
import {
  useAcceptFriendRequest,
  useAnswerFromInbox,
} from '@product/friends-client/use-accept-friend-request';
import { InboxChoiceRefused } from '@product/notifications-client/inbox-choice-failure';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

function refusingClient(code: string, message: string): MutationClient {
  return {
    query: async () => [],
    mutate: async () => ({
      ok: false,
      failures: [{ rule: code, code, message }],
    }),
    drain: async () => undefined,
  };
}

type Accept = (code: string, message: string) => Promise<unknown>;

async function refusalOf(accepting: Promise<void>): Promise<unknown> {
  return accepting.then(
    () => null,
    (error: unknown) => error
  );
}

function rendered<T>(client: MutationClient, use: () => T): T {
  const made: T[] = [];
  function Asker() {
    made.push(use());
    return null;
  }
  renderWithI18n(() => (
    <MutationClientContext value={client}>
      <Asker />
    </MutationClientContext>
  ));
  const [first] = made;
  if (first === undefined) throw new Error('The hook was never called.');
  return first;
}

const fromRequests: Accept = (code, message) =>
  refusalOf(
    rendered(refusingClient(code, message), useAcceptFriendRequest)('request-1')
  );

const fromInbox: Accept = (code, message) =>
  refusalOf(
    rendered(refusingClient(code, message), useAnswerFromInbox)(
      {
        markRead: async () => undefined,
        archive: async () => undefined,
        performAction: () =>
          Promise.reject(new InboxChoiceRefused(code, message)),
      },
      'notification-1',
      'accept'
    )
  );

test.each([
  ['the requests list', fromRequests],
  ['the inbox', fromInbox],
])(
  'a request from a deleted account gives that reason in %s',
  async (_place, accept) => {
    const shown = explained(
      'This request is no longer available because the account was deleted.'
    );
    expect(await accept('account_deleted', 'raw')).toMatchObject({
      name: shown.name,
      message: shown.message,
    });
  }
);

test.each([
  ['the requests list', fromRequests],
  ['the inbox', fromInbox],
])(
  'any other refusal in %s carries no reason to show, so a block stays private',
  async (_place, accept) => {
    expect(await accept('FORBIDDEN', 'You are blocked.')).toMatchObject({
      name: 'Error',
    });
  }
);

test('answering in the inbox without a connection says it needs one', async () => {
  const refusal = await fromInbox('OFFLINE', 'raw');
  expect(refusal).toMatchObject({
    name: explained('').name,
    message:
      "That change needs a connection. Try again when you're back online.",
  });
});

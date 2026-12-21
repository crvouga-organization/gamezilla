import { afterEach, expect, test } from 'bun:test';
import {
  useAcceptFriendRequest,
  useAnswerFromInbox,
} from '@libs/friends-client-ts/use-accept-friend-request';
import { InboxChoiceRefused } from '@libs/notifications-client-ts/inbox-choice-failure';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { explained } from '@pkgs/ui-semantic-client-ts/semantic-content';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

function refusingClient(code: string, message: string): MutationClient {
  return {
    query: () => Promise.resolve([]),
    mutate: () =>
      Promise.resolve({
        ok: false,
        failures: [{ rule: code, code, message }],
      }),
    drain: () => Promise.resolve(undefined),
  };
}

type Accept = (code: string, message: string) => Promise<unknown>;

function refusalOf(accepting: Promise<void>): Promise<unknown> {
  return new Promise<unknown>((resolve) => {
    resolve(
      accepting.then(
        () => null,
        (error: unknown) => error
      )
    );
  });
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
        markRead: () => Promise.resolve(undefined),
        archive: () => Promise.resolve(undefined),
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

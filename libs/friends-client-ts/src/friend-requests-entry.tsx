import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import {
  IncomingRequest,
  REQUESTS_SHOWN,
  useOpenRequester,
} from './friend-requests-aside';
import { NoFriendRequests } from './no-friend-requests';
import { useFriendRequests } from './use-friend-requests';

/**
 * Friend requests at the top of a phone's list of people (search, the
 * friends list), which has no column beside it, presentational: one
 * "Friend requests" row with how many are waiting, which opens to the same
 * requesters the desktop column lists (each opens their profile, where it
 * is answered). It stands there with nobody waiting too, so a request that
 * arrives never pushes the list below it.
 */
export function FriendRequestsEntryView(props: {
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** One asker's row. */
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const count = (): number => props.incomingIds.length;
  return (
    <Show when={count() > 0} fallback={<NoFriendRequests />}>
      <Collection scope="sequence">
        <Entry
          behavior="open"
          title={<Trans>Friend requests</Trans>}
          value={
            <Status subject="count" label={String(count())} meaning="unread" />
          }
          run={() => setOpen(true)}
        />
      </Collection>
      <Surface
        purpose="details"
        visible={open()}
        onClose={() => setOpen(false)}
        title={<Trans>Friend requests</Trans>}
      >
        <Collection scope="sequence">
          <For each={props.incomingIds.slice(0, REQUESTS_SHOWN)}>
            {(userId) => props.request(userId)}
          </For>
        </Collection>
      </Surface>
    </Show>
  );
}

/** {@link FriendRequestsEntryView} from synced requests. */
export function FriendRequestsEntry(): JSX.Element {
  const requests = useFriendRequests();
  const open = useOpenRequester();
  return (
    <FriendRequestsEntryView
      incomingIds={requests.incoming().map((request) => request.fromUserId)}
      request={(userId) => <IncomingRequest userId={userId} onOpen={open} />}
    />
  );
}

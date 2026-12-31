import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  FriendRequestRows,
  useIncomingRequestRows,
} from './friend-requests-aside';
import { NoFriendRequests } from './no-friend-requests';

/**
 * Friend requests at the top of a phone's list of people (search, the
 * friends list), which has no column beside it, presentational: one
 * "Friend requests" row with how many are waiting, which opens to the same
 * requesters the desktop column lists (each accepted in place, and opening
 * their profile). It stands there with nobody waiting too, so a request
 * that arrives never pushes the list below it.
 */
export function FriendRequestsEntryView(props: {
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** The requests are not read yet, so nobody waiting is not known either. */
  readonly loading?: boolean | undefined;
  /** One asker's row. */
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.incomingIds.length > 0}
      fallback={<NoFriendRequests loading={props.loading} />}
    >
      <WaitingRequests
        incomingIds={props.incomingIds}
        request={props.request}
      />
    </Show>
  );
}

function WaitingRequests(props: {
  readonly incomingIds: readonly string[];
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const count = (): number => props.incomingIds.length;
  return (
    <>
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
          <FriendRequestRows
            incomingIds={props.incomingIds}
            request={props.request}
          />
        </Collection>
      </Surface>
    </>
  );
}

/** {@link FriendRequestsEntryView} from synced requests. */
export function FriendRequestsEntry(): JSX.Element {
  const rows = useIncomingRequestRows();
  return (
    <FriendRequestsEntryView
      incomingIds={rows.incomingIds()}
      loading={rows.loading()}
      request={rows.request}
    />
  );
}

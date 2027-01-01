import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  FriendRequestCount,
  FriendRequestRows,
  useIncomingRequestRows,
} from './friend-requests-aside';
import { NoFriendRequests } from './no-friend-requests';

/**
 * The phone Friends list opens the same requests as the desktop column.
 * Keep the entry in place even when nobody is waiting so the list stays put.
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
  return (
    <>
      <Collection scope="sequence">
        <Entry
          behavior="open"
          title={<Trans>Friend requests</Trans>}
          value={<FriendRequestCount count={props.incomingIds.length} />}
          dataSet={{ testid: 'friend-requests-entry' }}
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

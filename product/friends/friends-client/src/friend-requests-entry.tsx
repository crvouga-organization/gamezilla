import { useScreenActive } from '@platform/clock-client/display-refresh';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FriendRequestRows } from './friend-request-rows';
import { useRequestPanel } from './friend-request-visit';
import {
  FriendRequestCount,
  OutgoingRequestCount,
  useFriendRequestRows,
} from './friend-requests-aside';
import { NoFriendRequests } from './no-friend-requests';

type RequestEntryProps = {
  readonly outgoingCount?: number | undefined;
  readonly outgoing?: JSX.Element;
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** The requests are not read yet, so nobody waiting is not known either. */
  readonly loading?: boolean | undefined;
  /** One asker's row. */
  readonly request: (userId: string) => JSX.Element;
};

export function FriendRequestsEntryView(props: RequestEntryProps): JSX.Element {
  return (
    <Show
      when={props.incomingIds.length > 0 || (props.outgoingCount ?? 0) > 0}
      fallback={<NoFriendRequests loading={props.loading} />}
    >
      <WaitingRequests
        incomingIds={props.incomingIds}
        request={props.request}
        outgoingCount={props.outgoingCount}
        outgoing={props.outgoing}
      />
    </Show>
  );
}

function WaitingRequests(props: RequestEntryProps): JSX.Element {
  const panel = useRequestPanel();
  const [open, setOpen] = createSteadySignal<boolean, boolean>(
    useScreenActive(),
    (active, previous) => active && previous === undefined && panel.resume
  );
  return (
    <>
      <Collection scope="sequence">
        <Entry
          behavior="open"
          title={<Trans>Friend requests</Trans>}
          description={
            <Show when={props.outgoingCount}>
              {(count) => <OutgoingRequestCount count={count()} />}
            </Show>
          }
          value={
            <Show when={props.incomingIds.length > 0}>
              <Trans>Incoming</Trans>{' '}
              <FriendRequestCount count={props.incomingIds.length} />
            </Show>
          }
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
        <Collection scope="sequence" dataSet={panel.dataSet}>
          <Show when={props.incomingIds.length > 0}>
            <FriendRequestRows
              ids={props.incomingIds}
              request={props.request}
            />
          </Show>
          {props.outgoing}
        </Collection>
      </Surface>
    </>
  );
}

/** {@link FriendRequestsEntryView} from synced requests. */
export function FriendRequestsEntry(): JSX.Element {
  const rows = useFriendRequestRows();
  return (
    <FriendRequestsEntryView
      incomingIds={rows.incomingIds()}
      outgoingCount={rows.outgoingCount()}
      outgoing={rows.outgoing()}
      loading={rows.loading()}
      request={rows.request}
    />
  );
}

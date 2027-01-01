import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type {
  FriendProfile,
  FriendRequest,
} from '@product/friends-shared/friends-types';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { AcceptDeclinePills } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { useAcceptFriendRequest } from './use-accept-friend-request';
import { useDeclineFriendRequest } from './use-decline-friend-request';
import { useFriendRequests } from './use-friend-requests';
import { usePersonLabel } from './use-person-label';

export const REQUESTS_SHOWN = 4;

/** The sheet and the desktop list both load requester profiles a few at a time. */
export function FriendRequestRows(props: {
  readonly incomingIds: readonly string[];
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  const [limit, setLimit] = createSignal(REQUESTS_SHOWN);
  const remaining = () => props.incomingIds.length - limit();
  return (
    <>
      <For each={props.incomingIds.slice(0, limit())}>
        {(userId) => props.request(userId)}
      </For>
      <Show when={remaining() > 0}>
        <Entry
          behavior="perform"
          title={<Trans>Show more requests</Trans>}
          description={
            <Plural
              value={remaining()}
              one="# more request"
              other="# more requests"
            />
          }
          run={() => setLimit((count) => count + REQUESTS_SHOWN)}
        />
      </Show>
    </>
  );
}

/** Open the asker's profile or answer the request in place. */
export function FriendRequestRow(props: {
  readonly profile: FriendProfile;
  readonly onOpen: () => void;
  readonly onAccept: () => Promise<void>;
  readonly onDecline: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const label = usePersonLabel();
  const name = createMemo(() => label(props.profile));
  const username = () => storedText(props.profile.username);
  return (
    <Entry
      behavior="visit"
      identity={
        <FriendProfileAvatar
          profile={props.profile}
          name={name()}
          purpose="requester"
        />
      }
      title={name()}
      description={t`Asked you`}
      secondaryAction={
        <AcceptDeclinePills
          compact
          requester={name()}
          onAccept={props.onAccept}
          onDecline={props.onDecline}
          acceptTestID={
            username() ? Handles.friendConfirm(username()) : undefined
          }
          declineTestID={
            username() ? Handles.friendDecline(username()) : undefined
          }
        />
      }
      href={`/profile/user/${props.profile.userId}`}
      navigate={() => props.onOpen()}
    />
  );
}

/** The total waiting for an answer, including requests beyond the first page. */
export function FriendRequestCount(props: {
  readonly count: number;
}): JSX.Element {
  return (
    <Status
      subject="count"
      label={String(props.count)}
      meaning="unread"
      dataSet={{ testid: 'friend-requests-count' }}
    />
  );
}

/** The desktop Friends column lists incoming requests and counts outgoing ones separately. */
export function FriendRequestsAsideView(props: {
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** Outgoing requests, including those still waiting for a connection. */
  readonly outgoingCount: number;
  /** One asker's row ({@link FriendRequestRow}). */
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.incomingIds.length > 0 || props.outgoingCount > 0}>
      <Collection
        scope="topic"
        title={
          <>
            <Trans>Friend requests</Trans>
            <Show when={props.incomingIds.length > 0}>
              {' '}
              <FriendRequestCount count={props.incomingIds.length} />
            </Show>
          </>
        }
        note={
          <Show when={props.outgoingCount > 0}>
            <Plural
              value={props.outgoingCount}
              one="# outgoing request is pending."
              other="# outgoing requests are pending."
            />
          </Show>
        }
      >
        <Show
          when={props.incomingIds.length > 0}
          fallback={
            <Entry
              behavior="read"
              title={<Trans>Nobody is waiting on you</Trans>}
            />
          }
        >
          <FriendRequestRows
            incomingIds={props.incomingIds}
            request={props.request}
          />
        </Show>
      </Collection>
    </Show>
  );
}

function useRequester(userId: () => string): () => FriendProfile {
  useSyncedProfiles(() => [userId()]);
  const row = useProfileRow(userId);
  return () => ({
    userId: userId(),
    username: row.row()?.username ?? markWritten('username', ''),
    avatarConfig: row.row()?.avatar_config ?? null,
  });
}

function IncomingRequest(props: {
  readonly request: FriendRequest;
  readonly onOpen: (profile: FriendProfile) => void;
}): JSX.Element {
  const profile = useRequester(() => props.request.fromUserId);
  const accept = useAcceptFriendRequest();
  const decline = useDeclineFriendRequest();
  return (
    <FriendRequestRow
      profile={profile()}
      onOpen={() => props.onOpen(profile())}
      onAccept={() => accept(props.request.id)}
      onDecline={() => decline(props.request.id)}
    />
  );
}

export function useIncomingRequestRows(): {
  readonly incomingIds: () => readonly string[];
  readonly loading: () => boolean;
  readonly request: (userId: string) => JSX.Element;
  readonly outgoingCount: () => number;
} {
  const requests = useFriendRequests();
  const open = useOpenRequester();
  const byAsker = createMemo(
    () => new Map(requests.incoming().map((entry) => [entry.fromUserId, entry]))
  );
  return {
    incomingIds: () => requests.incoming().map((entry) => entry.fromUserId),
    loading: requests.isLoading,
    request: (userId) => (
      <Show when={byAsker().get(userId)} keyed>
        {(entry) => <IncomingRequest request={entry} onOpen={open} />}
      </Show>
    ),
    outgoingCount: () => requests.outgoing().length,
  };
}

function useOpenRequester(): (profile: FriendProfile) => void {
  const router = useRouter();
  return (profile) =>
    router.push({
      pathname: '/profile/user/[userId]',
      params: {
        userId: profile.userId,
        username: storedText(profile.username),
        avatarConfig: profile.avatarConfig ?? '',
      },
    });
}

/** Synced requests beside the desktop Friends list. */
export function FriendRequestsAside(): JSX.Element {
  const rows = useIncomingRequestRows();
  return (
    <FriendRequestsAsideView
      incomingIds={rows.incomingIds()}
      outgoingCount={rows.outgoingCount()}
      request={rows.request}
    />
  );
}

import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type {
  FriendProfile,
  FriendRequest,
} from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { SingleActionPill } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { useAcceptFriendRequest } from './use-accept-friend-request';
import { useFriendRequests } from './use-friend-requests';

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

/**
 * One person who asked to be friends: the row opens their profile (where
 * the request can be declined too) and ends in Accept, the usual answer,
 * so a request is settled where it is listed. A narrow column has room for
 * the one control beside a name, not for two.
 */
export function FriendRequestRow(props: {
  readonly profile: FriendProfile;
  readonly onOpen: () => void;
  readonly accept?: JSX.Element | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const moderation = useModeration();
  const name = createMemo(() =>
    usernameLabel(moderation(), props.profile.username, props.profile.userId)
  );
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
      secondaryAction={props.accept}
      href={`/profile/user/${props.profile.userId}`}
      navigate={() => props.onOpen()}
    />
  );
}

/** Accept at a requester row's end, with its own progress and failure. */
export function AcceptRequestPill(props: {
  readonly username: string;
  readonly userId?: string;
  readonly onAccept: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const moderation = useModeration();
  const requester = createMemo(() =>
    props.userId
      ? usernameLabel(moderation(), props.username, props.userId)
      : ''
  );
  return (
    <SingleActionPill
      compact
      operation={() => props.onAccept()}
      idle={<Trans>Accept</Trans>}
      name={
        requester() ? t`Accept friend request from ${requester()}` : undefined
      }
      loading={t`Accepting…`}
      error={t`Couldn't accept`}
      outcome="friend-request-accepted"
      testID={
        props.username.length > 0
          ? Handles.friendConfirm(props.username)
          : undefined
      }
    />
  );
}

/**
 * Friend requests in a desktop column, presentational: who asked to be
 * friends (each row accepts in place and opens their profile, where it
 * can be declined), and how many outgoing requests are pending.
 * Nothing while there are none.
 */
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
        title={<Trans>Friend requests</Trans>}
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
  return (
    <FriendRequestRow
      profile={profile()}
      onOpen={() => props.onOpen(profile())}
      accept={
        <AcceptRequestPill
          username={storedText(profile().username)}
          userId={profile().userId}
          onAccept={() => accept(props.request.id)}
        />
      }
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

/**
 * Friend requests beside a list of people on a desktop (search, the
 * friends list), from synced requests. Nothing while there are none.
 */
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

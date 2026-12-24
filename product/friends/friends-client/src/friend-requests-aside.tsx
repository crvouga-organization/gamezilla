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
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { SingleActionPill } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { useAcceptFriendRequest } from './use-accept-friend-request';
import { useFriendRequests } from './use-friend-requests';

export const REQUESTS_SHOWN = 4;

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
      behavior="open"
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
      run={() => props.onOpen()}
    />
  );
}

/** Accept at a requester row's end, with its own progress and failure. */
export function AcceptRequestPill(props: {
  readonly username: string;
  readonly onAccept: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <SingleActionPill
      compact
      operation={() => props.onAccept()}
      idle={<Trans>Accept</Trans>}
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
 * can be declined), and how many the person sent are still waiting.
 * Nothing while there are none.
 */
export function FriendRequestsAsideView(props: {
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** How many requests the person sent are still waiting. */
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
              one="You sent # request that is still waiting."
              other="You sent # requests that are still waiting."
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
          <For each={props.incomingIds.slice(0, REQUESTS_SHOWN)}>
            {(userId) => props.request(userId)}
          </For>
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
          onAccept={() => accept(props.request.id)}
        />
      }
    />
  );
}

export function useIncomingRequestRows(): {
  readonly incomingIds: () => readonly string[];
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

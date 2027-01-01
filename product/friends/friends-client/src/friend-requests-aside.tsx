import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import {
  AcceptDeclinePills,
  SingleActionPill,
} from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { FriendRequestRows, useRequestAnswer } from './friend-request-rows';
import { useRequestPanel } from './friend-request-visit';
import { useAcceptFriendRequest } from './use-accept-friend-request';
import { useCancelFriendRequest } from './use-cancel-friend-request';
import { useDeclineFriendRequest } from './use-decline-friend-request';
import { useFriendRequests } from './use-friend-requests';
import { usePersonLabel } from './use-person-label';

type RequestPerson = {
  readonly profile: FriendProfile;
  readonly onOpen: () => void;
};

function RequestEntry(
  props: RequestPerson & {
    readonly name: string;
    readonly description: string;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <Entry
      behavior="visit"
      dataSet={{ kind: 'friend-request' }}
      identity={
        <FriendProfileAvatar
          profile={props.profile}
          name={props.name}
          purpose="requester"
        />
      }
      title={props.name}
      description={props.description}
      secondaryAction={
        <Section purpose="contained">
          <Section purpose="member">{props.children}</Section>
        </Section>
      }
      href={`/profile/user/${props.profile.userId}`}
      navigate={() => props.onOpen()}
    />
  );
}

/** Open the asker's profile or answer the request in place. */
export function FriendRequestRow(
  props: RequestPerson & {
    readonly onAccept: () => Promise<void>;
    readonly onDecline: () => Promise<void>;
  }
): JSX.Element {
  const { t } = useLingui();
  const label = usePersonLabel();
  const answerRequest = useRequestAnswer();
  const name = createMemo(() => label(props.profile));
  const username = () => storedText(props.profile.username);
  return (
    <RequestEntry
      profile={props.profile}
      onOpen={props.onOpen}
      name={name()}
      description={t`Asked you`}
    >
      <AcceptDeclinePills
        requester={name()}
        onAccept={() => answerRequest(props.onAccept)}
        onDecline={() => answerRequest(props.onDecline)}
        acceptTestID={
          username() ? Handles.friendConfirm(username()) : undefined
        }
        declineTestID={
          username() ? Handles.friendDecline(username()) : undefined
        }
      />
    </RequestEntry>
  );
}

/** A sender can inspect the recipient or cancel without searching again. */
export function OutgoingRequestRow(
  props: RequestPerson & {
    readonly onCancel: () => Promise<void>;
  }
): JSX.Element {
  const { t } = useLingui();
  const label = usePersonLabel();
  const answerRequest = useRequestAnswer();
  const name = createMemo(() => label(props.profile));
  const username = () => storedText(props.profile.username);
  return (
    <RequestEntry
      profile={props.profile}
      onOpen={props.onOpen}
      name={name()}
      description={t`Outgoing request pending`}
    >
      <SingleActionPill
        alternative
        operation={() => answerRequest(props.onCancel)}
        idle={<Trans>Cancel request</Trans>}
        name={t`Cancel request to ${name()}`}
        loading={t`Cancelling…`}
        error={t`Couldn't cancel`}
        testID={username() ? Handles.friendCancel(username()) : undefined}
      />
    </RequestEntry>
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

/** Pending covers both a confirmed request and a send waiting for connectivity. */
export function OutgoingRequestCount(props: {
  readonly count: number;
}): JSX.Element {
  return (
    <Plural
      value={props.count}
      one="# outgoing request is pending."
      other="# outgoing requests are pending."
    />
  );
}

/** The desktop Friends column reserves the unread badge for incoming requests. */
export function FriendRequestsAsideView(props: {
  /** Who asked to be friends, by account id, newest first. */
  readonly incomingIds: readonly string[];
  /** Outgoing requests, including those still waiting for a connection. */
  readonly outgoingCount: number;
  readonly outgoing?: JSX.Element;
  /** One asker's row ({@link FriendRequestRow}). */
  readonly request: (userId: string) => JSX.Element;
}): JSX.Element {
  const panel = useRequestPanel();
  return (
    <Show when={props.incomingIds.length > 0 || props.outgoingCount > 0}>
      <Collection
        scope="topic"
        dataSet={panel.dataSet}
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
            <OutgoingRequestCount count={props.outgoingCount} />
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
          <FriendRequestRows ids={props.incomingIds} request={props.request} />
        </Show>
        {props.outgoing}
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

type SyncedRequest = {
  readonly userId: string;
  readonly requestId: string;
  readonly onOpen: (profile: FriendProfile) => void;
};

function IncomingRequest(props: SyncedRequest): JSX.Element {
  const profile = useRequester(() => props.userId);
  const accept = useAcceptFriendRequest();
  const decline = useDeclineFriendRequest();
  return (
    <FriendRequestRow
      profile={profile()}
      onOpen={() => props.onOpen(profile())}
      onAccept={() => accept(props.requestId)}
      onDecline={() => decline(props.requestId)}
    />
  );
}

function OutgoingRequest(props: SyncedRequest): JSX.Element {
  const profile = useRequester(() => props.userId);
  const cancel = useCancelFriendRequest();
  return (
    <OutgoingRequestRow
      profile={profile()}
      onOpen={() => props.onOpen(profile())}
      onCancel={() => cancel(props.requestId, props.userId)}
    />
  );
}

export function useFriendRequestRows(): {
  readonly incomingIds: () => readonly string[];
  readonly loading: () => boolean;
  readonly request: (userId: string) => JSX.Element;
  readonly outgoingCount: () => number;
  readonly outgoing: () => JSX.Element;
} {
  const requests = useFriendRequests();
  const open = useOpenRequester();
  const byAsker = createMemo(
    () =>
      new Map(requests.incoming().map((entry) => [entry.fromUserId, entry.id]))
  );
  const byRecipient = createMemo(
    () =>
      new Map(requests.outgoing().map((entry) => [entry.toUserId, entry.id]))
  );
  return {
    incomingIds: () => [...byAsker().keys()],
    loading: requests.isLoading,
    request: (userId) => (
      <Show when={byAsker().get(userId)} keyed>
        {(requestId) => (
          <IncomingRequest
            requestId={requestId}
            userId={userId}
            onOpen={open}
          />
        )}
      </Show>
    ),
    outgoingCount: () => requests.outgoing().length,
    outgoing: () => (
      <Show when={requests.outgoing().length > 0}>
        <FriendRequestRows
          ids={[...byRecipient().keys()]}
          outgoing
          request={(id) => (
            <Show when={byRecipient().get(id)} keyed>
              {(requestId) => (
                <OutgoingRequest
                  requestId={requestId}
                  userId={id}
                  onOpen={open}
                />
              )}
            </Show>
          )}
        />
      </Show>
    ),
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
  const rows = useFriendRequestRows();
  return (
    <FriendRequestsAsideView
      incomingIds={rows.incomingIds()}
      outgoingCount={rows.outgoingCount()}
      outgoing={rows.outgoing()}
      request={rows.request}
    />
  );
}

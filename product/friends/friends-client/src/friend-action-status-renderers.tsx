import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Signal, Status } from '@platform/ui-semantic-client/semantic-status';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type { FriendshipStatus } from '@product/friends-shared/friends-types';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { type Accessor, Match, Show, Switch } from 'solid-js';
import {
  AcceptDeclinePills,
  SingleActionPill,
} from './friend-action-pill-buttons';
import { useFriendRequestErrorText } from './friend-request-error-label';
import type { FriendRequestDelivery } from './friend-request-feedback-view';

type WrapMutation = (fn: () => Promise<void>) => () => Promise<void>;

type ActionContext = {
  readonly username: string | undefined;
  readonly displayName: string | undefined;
  readonly compact: boolean;
};

type RelationshipIntent = 'neutral' | 'success';

function RelationshipStatus(props: {
  readonly label: JSX.Element;
  readonly intent: RelationshipIntent;
  readonly testId?: string | undefined;
}): JSX.Element {
  return (
    <Section purpose="attribute" testId={props.testId}>
      <Show when={props.intent === 'success'}>
        <Signal event="accepted" />
      </Show>
      <Phrase
        purpose="outcome"
        meaning={props.intent === 'success' ? 'success' : 'inactive'}
      >
        {props.label}
      </Phrase>
    </Section>
  );
}

function renderBlockedByThem(): JSX.Element {
  return (
    <RelationshipStatus label={<Trans>Unavailable</Trans>} intent="neutral" />
  );
}

function renderBlockedByMe(
  wrap: WrapMutation,
  mutations: FriendActionMutations,
  { username, displayName, compact }: ActionContext
): JSX.Element {
  const { t } = useLingui();
  return (
    <SingleActionPill
      compact={compact}
      operation={wrap(mutations.unblock)}
      idle={<Trans>Unblock</Trans>}
      name={displayName ? t`Unblock ${displayName}` : undefined}
      loading={t`Unblocking…`}
      error={t`Couldn't unblock`}
      testID={
        username !== undefined && username.length > 0
          ? Handles.friendUnblock(username)
          : undefined
      }
    />
  );
}

function renderPendingIncoming(
  wrap: WrapMutation,
  mutations: FriendActionMutations,
  { username, displayName, compact }: ActionContext
): JSX.Element {
  return (
    <AcceptDeclinePills
      compact={compact}
      requester={displayName}
      onAccept={wrap(mutations.confirmRequest)}
      onDecline={wrap(mutations.deleteRequest)}
      acceptTestID={
        username !== undefined && username.length > 0
          ? Handles.friendConfirm(username)
          : undefined
      }
      declineTestID={
        username !== undefined && username.length > 0
          ? Handles.friendDecline(username)
          : undefined
      }
    />
  );
}

/** A saved outgoing request is pending until its own send is confirmed. */
export function FriendRequestDeliveryTag(props: {
  readonly delivery?: FriendRequestDelivery;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <Status label={<Trans>Request pending</Trans>} meaning="info" />
      }
    >
      <Match when={props.delivery === 'confirmed'}>
        <Status label={<Trans>Request sent</Trans>} meaning="info" />
      </Match>
      <Match when={props.delivery === 'rejected'}>
        <Status
          label={<Trans>Friend request not sent.</Trans>}
          meaning="warning"
        />
      </Match>
    </Switch>
  );
}

/**
 * "Asked you": they asked the person to be friends, as the same info tag
 * under their name as "Request sent", so a row's Accept / Decline says what
 * it answers. Short, so it fits beside both pills on a phone.
 */
export function FriendRequestReceivedTag(): JSX.Element {
  return <Status label={<Trans>Asked you</Trans>} meaning="info" />;
}

function renderPendingOutgoing(
  wrap: WrapMutation,
  mutations: FriendActionMutations,
  { username, displayName, compact }: ActionContext,
  delivery: Accessor<FriendRequestDelivery>
): JSX.Element {
  const { t } = useLingui();
  const named = username !== undefined && username.length > 0;
  const cancel = (
    <SingleActionPill
      compact={compact}
      operation={wrap(mutations.cancelRequest)}
      idle={<Trans>Cancel request</Trans>}
      name={displayName ? t`Cancel request to ${displayName}` : undefined}
      loading={t`Cancelling…`}
      error={t`Couldn't cancel`}
      alternative
      testID={named ? Handles.friendCancel(username) : undefined}
    />
  );
  return compact ? (
    cancel
  ) : (
    <Section purpose="request">
      <Show when={delivery() === undefined || delivery() === 'confirmed'}>
        <FriendRequestDeliveryTag delivery={delivery()} />
      </Show>
      <Section purpose="operation">{cancel}</Section>
    </Section>
  );
}

function renderFriends(username: string | undefined): JSX.Element {
  return (
    <RelationshipStatus
      label={<Trans>Friends</Trans>}
      intent="success"
      testId={
        username !== undefined && username.length > 0
          ? Handles.friendStatusFriends(username)
          : undefined
      }
    />
  );
}

function renderNone(
  wrap: WrapMutation,
  mutations: FriendActionMutations,
  addFailureCode: Accessor<string | null>,
  { username, displayName, compact }: ActionContext
): JSX.Element {
  const { t } = useLingui();
  const sendFailureText = useFriendRequestErrorText();
  return (
    <Section purpose="command">
      <SingleActionPill
        compact={compact}
        task="invite"
        operation={wrap(mutations.addFriend)}
        idle={<Trans>Add friend</Trans>}
        name={displayName ? t`Add friend (${displayName})` : undefined}
        loading={t`Sending…`}
        error={sendFailureText(addFailureCode() ?? '')}
        outcome="friend-request-sent"
        testID={
          username !== undefined && username.length > 0
            ? Handles.friendAdd(username)
            : undefined
        }
      />
    </Section>
  );
}

export function renderFriendActionPillsForStatus({
  status,
  delivery,
  mutations,
  addFailureCode,
  wrap,
  username,
  displayName,
  compact,
}: {
  status: FriendshipStatus;
  delivery: Accessor<FriendRequestDelivery>;
  mutations: FriendActionMutations;
  addFailureCode: Accessor<string | null>;
  wrap: WrapMutation;
  username?: string | undefined;
  displayName?: string | undefined;
  compact: boolean;
}): JSX.Element {
  const context = { username, displayName, compact };
  switch (status) {
    case 'blocked_by_them':
      return renderBlockedByThem();
    case 'blocked_by_me':
      return renderBlockedByMe(wrap, mutations, context);
    case 'pending_incoming':
      return renderPendingIncoming(wrap, mutations, context);
    case 'pending_outgoing':
      return renderPendingOutgoing(wrap, mutations, context, delivery);
    case 'friends':
      return renderFriends(username);
    default:
      return renderNone(wrap, mutations, addFailureCode, context);
  }
}

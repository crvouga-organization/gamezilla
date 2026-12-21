import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { storedText } from '@libs/moderation-shared-ts/user-written';
import { displayNotification } from '@libs/notifications-client-ts/notification-display';
import { notificationOutcome } from '@libs/notifications-client-ts/notification-outcome';
import type { Notification } from '@libs/notifications-shared-ts/notification';
import type { NotificationCardActions } from '@libs/notifications-shared-ts/notification-action';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Action,
  useConfirmNavigation,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Prompt, Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { useAnswerFromInbox } from './use-accept-friend-request';
import { useFriendRequestDecision } from './use-friend-request-decision';

type FriendRequestDecision = ReturnType<typeof useFriendRequestDecision>;
type RequestProfile = ReturnType<typeof profileFromFriendRequestNotification>;

function findAction(
  interaction: Notification,
  id: string
): { id: string; label: string; soundKey?: string } | undefined {
  const action = interaction.actions.find((item) => item.id === id);
  if (action === undefined) return undefined;
  return {
    id: action.id,
    label: action.label,
    ...(action.soundKey !== undefined ? { soundKey: action.soundKey } : {}),
  };
}

function usernameFrom(interaction: Notification): string {
  return typeof interaction.payload['fromUsername'] === 'string'
    ? interaction.payload['fromUsername']
    : '';
}

function AcceptButton(props: {
  interaction: Notification;
  actions: NotificationCardActions;
  onDone: () => void;
  decision: FriendRequestDecision;
}): JSX.Element {
  const { t } = useLingui();
  const accept = createMemo(() => findAction(props.interaction, 'accept'));
  const username = createMemo(() => usernameFrom(props.interaction));
  const answer = useAnswerFromInbox();
  const onAnswer = async (): Promise<void> => {
    await answer(props.actions, props.interaction.id, 'accept');
    props.onDone();
  };
  const mutation = useOperation({
    operation: () => props.decision.run(onAnswer),
    get disabled() {
      return props.decision.pending();
    },
    get labels() {
      return {
        idle: accept()?.label ?? t`Accept`,
        loading: t`Accepting…`,
        error: t`Couldn't accept`,
      };
    },
    get outcome() {
      return notificationOutcome(accept()) ?? 'friend-request-accepted';
    },
  });
  return (
    <Action
      operation={mutation}
      dataSet={
        username().length > 0
          ? {
              testid: Handles.notificationsFriendRequestAccept(username()),
            }
          : undefined
      }
    />
  );
}

function DeclineButton(props: {
  interaction: Notification;
  actions: NotificationCardActions;
  onDone: () => void;
  decision: FriendRequestDecision;
}): JSX.Element {
  const { t } = useLingui();
  const decline = createMemo(() => findAction(props.interaction, 'decline'));
  const username = createMemo(() => usernameFrom(props.interaction));
  const answer = useAnswerFromInbox();
  const onAnswer = async (): Promise<void> => {
    await answer(props.actions, props.interaction.id, 'decline');
    props.onDone();
  };
  const mutation = useOperation({
    operation: () => props.decision.run(onAnswer),
    get disabled() {
      return props.decision.pending();
    },
    get labels() {
      return {
        idle: decline()?.label ?? t`Decline`,
        loading: t`Declining…`,
        error: t`Couldn't decline`,
      };
    },
    outcome: 'friend-request-declined',
  });
  return (
    <Action
      purpose="support"
      operation={mutation}
      dataSet={
        username().length > 0
          ? {
              testid: Handles.notificationsFriendRequestDecline(username()),
            }
          : undefined
      }
    />
  );
}

function ViewProfileButton(props: {
  interaction: Notification;
  username: string;
  decision: FriendRequestDecision;
  onClose: () => void;
}): JSX.Element {
  const router = useRouter();
  const confirmNavigation = useConfirmNavigation();
  const onViewProfile = () => {
    if (props.decision.pending()) return;
    confirmNavigation(() =>
      untrack(() => {
        if (props.decision.pending()) return;
        props.onClose();
        const deepLink = props.interaction.deepLink;
        if (deepLink === undefined) return;
        router.push({
          pathname: deepLink.path,
          ...(deepLink.params !== undefined ? { params: deepLink.params } : {}),
        });
      })
    );
  };
  return (
    <Action
      purpose="support"
      label={<Trans>View profile</Trans>}
      disabled={props.decision.pending()}
      run={onViewProfile}
      dataSet={
        props.username.length > 0
          ? {
              testid: Handles.notificationsFriendRequestViewProfile(
                props.username
              ),
            }
          : undefined
      }
    />
  );
}

function RequestSummary(props: {
  profile: RequestProfile;
  title: string;
}): JSX.Element {
  return (
    <Section purpose="setup">
      <Show when={props.profile.userId.length > 0}>
        <FriendProfileAvatar profile={props.profile} purpose="invitation" />
      </Show>
      <Narrative purpose="conclusion">{props.title}</Narrative>
    </Section>
  );
}

export type FriendRequestDecisionModalProps = {
  readonly visible: boolean;
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly onClose: () => void;
};

export function FriendRequestDecisionModal(
  props: FriendRequestDecisionModalProps
): JSX.Element {
  const decision = useFriendRequestDecision();
  const moderation = useModeration();
  const profile = createMemo(() =>
    profileFromFriendRequestNotification(props.interaction)
  );
  const title = createMemo(
    () => displayNotification(moderation(), props.interaction).title
  );

  return (
    <Surface
      pending={decision.pending()}
      purpose="decision"
      visible={props.visible}
      onClose={() => {
        if (!decision.pending()) props.onClose();
      }}
      title={<Trans>Friend request</Trans>}
    >
      <Prompt
        outcome="choose"
        choices={
          <>
            <AcceptButton
              interaction={props.interaction}
              actions={props.actions}
              onDone={props.onClose}
              decision={decision}
            />
            <DeclineButton
              interaction={props.interaction}
              actions={props.actions}
              onDone={props.onClose}
              decision={decision}
            />
            <ViewProfileButton
              interaction={props.interaction}
              username={storedText(profile().username)}
              decision={decision}
              onClose={props.onClose}
            />
          </>
        }
      >
        {' '}
        <RequestSummary profile={profile()} title={title()} />
      </Prompt>
    </Surface>
  );
}

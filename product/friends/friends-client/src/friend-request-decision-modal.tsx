import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
  useConfirmNavigation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useModeration } from '@product/moderation-client/moderation-context';
import { storedText } from '@product/moderation-shared/user-written';
import { displayNotification } from '@product/notifications-client/notification-display';
import { notificationOutcome } from '@product/notifications-client/notification-outcome';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { requestIsGone, useAnswerFromInbox } from './use-accept-friend-request';
import { useFriendRequestDecision } from './use-friend-request-decision';

const ANSWERS = ['accept', 'decline'] as const;

type FriendRequestDecision = ReturnType<typeof useFriendRequestDecision>;
type RequestProfile = ReturnType<typeof profileFromFriendRequestNotification>;

type AnswerAttempt = {
  operation: Operation;
  disabled: () => boolean;
};

function AnswerButton(props: {
  onAttempt: (attempt: AnswerAttempt | undefined) => void;
  choice: (typeof ANSWERS)[number];
  interaction: Notification;
  actions: NotificationCardActions;
  username: string;
  onDone: () => void;
  decision: FriendRequestDecision;
  gone: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const accepting = () => props.choice === 'accept';
  const action = createMemo(() =>
    props.interaction.actions.find((item) => item.id === props.choice)
  );
  const answer = useAnswerFromInbox();
  const disabled = () =>
    props.gone || props.decision.pending() || action()?.disabled === true;
  const onAnswer = async (): Promise<void> => {
    props.onAttempt({ operation: mutation, disabled });
    await answer(props.actions, props.interaction.id, props.choice);
    props.onDone();
  };
  const mutation: Operation = useOperation({
    inlineError: true,
    operation: () => props.decision.run(onAnswer),
    get disabled() {
      return disabled();
    },
    get labels() {
      return {
        idle: action()?.label ?? (accepting() ? t`Accept` : t`Decline`),
        loading: accepting() ? t`Accepting…` : t`Declining…`,
        error: accepting() ? t`Couldn't accept` : t`Couldn't decline`,
      };
    },
    get outcome() {
      return (
        notificationOutcome(action()) ??
        (accepting() ? 'friend-request-accepted' : 'friend-request-declined')
      );
    },
  });
  onCleanup(() => props.onAttempt(undefined));
  const testId = () =>
    accepting()
      ? Handles.notificationsFriendRequestAccept(props.username)
      : Handles.notificationsFriendRequestDecline(props.username);
  return (
    <Action
      purpose={accepting() ? 'primary' : 'support'}
      operation={mutation}
      dataSet={props.username.length > 0 ? { testid: testId() } : undefined}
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
        const deepLink = props.interaction.deepLink;
        if (deepLink === undefined) return;
        props.onClose();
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
  attempt: AnswerAttempt | undefined;
  gone: boolean;
  profile: RequestProfile;
  interaction: Notification;
}): JSX.Element {
  const moderation = useModeration();
  const title = createMemo(
    () => displayNotification(moderation(), props.interaction).title
  );
  return (
    <Section purpose="setup">
      <Show
        when={
          !props.attempt?.operation.failureMessage() &&
          props.profile.userId.length > 0
        }
      >
        <FriendProfileAvatar profile={props.profile} purpose="invitation" />
      </Show>
      <Narrative purpose="conclusion">{title()}</Narrative>
      <Show when={props.attempt?.operation.failureMessage()}>
        {(message) => (
          <>
            <Narrative
              purpose="annotation"
              meaning="failure"
              update="urgent"
              testId={Handles.friendRequestRefusal}
            >
              {message()}
            </Narrative>
            <Show when={!props.gone}>
              <Action
                scope="item"
                purpose="alternative"
                label={<Trans>Try again</Trans>}
                disabled={props.attempt?.disabled()}
                run={() => {
                  const attempt = props.attempt;
                  if (attempt && !attempt.disabled())
                    void attempt.operation.run();
                }}
              />
            </Show>
          </>
        )}
      </Show>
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
  const [attempt, setAttempt] = createSignal<AnswerAttempt>();
  const gone = () => requestIsGone(attempt()?.operation.error());
  const profile = createMemo(() =>
    profileFromFriendRequestNotification(props.interaction)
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
            <For each={ANSWERS}>
              {(choice) => (
                <AnswerButton
                  onAttempt={setAttempt}
                  choice={choice}
                  username={storedText(profile().username)}
                  interaction={props.interaction}
                  actions={props.actions}
                  onDone={props.onClose}
                  decision={decision}
                  gone={gone()}
                />
              )}
            </For>
            <Show when={props.interaction.deepLink}>
              <ViewProfileButton
                interaction={props.interaction}
                username={storedText(profile().username)}
                decision={decision}
                onClose={props.onClose}
              />
            </Show>
          </>
        }
      >
        <RequestSummary
          attempt={attempt()}
          gone={gone()}
          profile={profile()}
          interaction={props.interaction}
        />
      </Prompt>
    </Surface>
  );
}

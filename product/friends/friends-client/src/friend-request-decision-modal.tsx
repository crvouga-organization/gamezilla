import { createSteadySignal } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
  type Operation,
  useConfirmNavigation,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useModeration } from '@product/moderation-client/moderation-context';
import { storedText } from '@product/moderation-shared/user-written';
import { notificationOutcome } from '@product/notifications-client/notification-outcome';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { displayNotification } from '@product/notifications-shared/notification-display';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, untrack } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { requestIsGone, useAnswerFromInbox } from './use-accept-friend-request';
import { useFriendRequestDecision } from './use-friend-request-decision';

const ANSWERS = ['accept', 'decline'] as const;

type FriendRequestDecision = ReturnType<typeof useFriendRequestDecision>;
type RequestProfile = ReturnType<typeof profileFromFriendRequestNotification>;
type Answer = (typeof ANSWERS)[number];

type FailedAnswer = {
  choice: Answer;
  operation: Operation;
  focus: Continuation;
};

type AnswerButtonProps = {
  onFailure: (failed: FailedAnswer) => void;
  retry: Answer | undefined;
  choice: Answer;
  interaction: Notification;
  actions: NotificationCardActions;
  username: string;
  onDone: () => void;
  decision: FriendRequestDecision;
  gone: boolean;
};

function useAnswerButton(props: AnswerButtonProps) {
  const { t } = useLingui();
  const focus = useContinuation();
  const accepting = () => props.choice === 'accept';
  const retrying = () => props.retry === props.choice;
  const action = createMemo(() =>
    props.interaction.actions.find((item) => item.id === props.choice)
  );
  const answer = useAnswerFromInbox();
  const submit = () =>
    answer(props.actions, props.interaction.id, props.choice);
  const mutation: Operation = useOperation({
    inlineError: true,
    operation: () => props.decision.run(submit),
    onSuccess: () => props.onDone(),
    onError: (error) => {
      if (props.decision.pending()) return;
      props.onFailure({ choice: props.choice, operation: mutation, focus });
      if (!requestIsGone(error)) focus.resume();
    },
    get disabled() {
      return (
        props.gone || props.decision.pending() || action()?.disabled === true
      );
    },
    get labels() {
      return {
        idle: retrying()
          ? accepting()
            ? t`Try accepting again`
            : t`Try declining again`
          : (action()?.label ?? (accepting() ? t`Accept` : t`Decline`)),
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
  return { accepting, retrying, mutation, focus };
}

function AnswerButton(props: AnswerButtonProps): JSX.Element {
  const { accepting, retrying, mutation, focus } = useAnswerButton(props);
  const testId = () =>
    accepting()
      ? Handles.notificationsFriendRequestAccept(props.username)
      : Handles.notificationsFriendRequestDecline(props.username);
  return (
    <Show when={props.retry === undefined || retrying()}>
      <Action
        purpose={accepting() || retrying() ? 'primary' : 'support'}
        operation={mutation}
        continuation={focus}
        dataSet={props.username.length > 0 ? { testid: testId() } : undefined}
      />
    </Show>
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
  failure: string | undefined;
  profile: RequestProfile;
  interaction: Notification;
}): JSX.Element {
  const moderation = useModeration();
  const title = createMemo(
    () => displayNotification(moderation(), props.interaction).title
  );
  return (
    <Section purpose="setup">
      <Show when={!props.failure && props.profile.userId.length > 0}>
        <FriendProfileAvatar profile={props.profile} purpose="invitation" />
      </Show>
      <Narrative purpose="conclusion">{title()}</Narrative>
      <Show when={props.failure}>
        {(message) => (
          <Narrative
            purpose="annotation"
            meaning="failure"
            update="urgent"
            testId={Handles.friendRequestRefusal}
          >
            {message()}
          </Narrative>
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
  return (
    <Show when={props.interaction.id} keyed>
      {(_id) => (
        <RequestDialog
          visible={props.visible}
          interaction={props.interaction}
          actions={props.actions}
          onClose={props.onClose}
        />
      )}
    </Show>
  );
}

function RequestDialog(props: FriendRequestDecisionModalProps): JSX.Element {
  const decision = useFriendRequestDecision();
  const [failed, setFailed] = createSteadySignal<
    boolean,
    FailedAnswer | undefined
  >(
    () => props.visible,
    () => undefined
  );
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
          <RequestChoices
            request={props}
            username={storedText(profile().username)}
            decision={decision}
            failed={failed()}
            onFailure={setFailed}
          />
        }
      >
        <RequestSummary
          failure={failed()?.operation.failureMessage()}
          profile={profile()}
          interaction={props.interaction}
        />
      </Prompt>
    </Surface>
  );
}

function RequestChoices(props: {
  request: FriendRequestDecisionModalProps;
  username: string;
  decision: FriendRequestDecision;
  failed: FailedAnswer | undefined;
  onFailure: (failure: FailedAnswer | undefined) => void;
}): JSX.Element {
  const gone = () => requestIsGone(props.failed?.operation.error());
  const retry = () => (gone() ? undefined : props.failed);
  const changeAnswer = () => {
    const previous = retry();
    if (!previous || props.decision.pending()) return;
    previous.operation.reset();
    props.onFailure(undefined);
    previous.focus.resume();
  };
  return (
    <>
      <For each={ANSWERS}>
        {(choice) => (
          <AnswerButton
            onFailure={props.onFailure}
            retry={retry()?.choice}
            choice={choice}
            username={props.username}
            interaction={props.request.interaction}
            actions={props.request.actions}
            onDone={props.request.onClose}
            decision={props.decision}
            gone={gone()}
          />
        )}
      </For>
      <Show when={retry()}>
        <Action
          purpose="alternative"
          label={<Trans>Change answer</Trans>}
          disabled={props.decision.pending()}
          run={changeAnswer}
        />
        <Action
          purpose="support"
          label={<Trans>Cancel</Trans>}
          disabled={props.decision.pending()}
          run={props.request.onClose}
        />
      </Show>
      <Show when={!retry() && props.request.interaction.deepLink}>
        <ViewProfileButton
          interaction={props.request.interaction}
          username={props.username}
          decision={props.decision}
          onClose={props.request.onClose}
        />
      </Show>
    </>
  );
}
